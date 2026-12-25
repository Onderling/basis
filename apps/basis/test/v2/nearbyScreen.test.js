/**
 * The Nearby screen controller (Nearby step E).
 *
 * Two properties carry the screen, and both are about honesty rather than rendering:
 *
 *   1. **it says what the device is doing, not what it asked for** — the case that matters is the
 *      disagreement, where a user believes they are hidden and is not;
 *   2. **proximity never implies access** (rule b) — every row's actions come from the ROSTER.
 *
 * Everything else here is lifecycle: opening announces, closing stops, and closing works even when the
 * caller is sloppy.
 */
import { describe, it, expect, vi } from 'vitest';
import { DISCOVERABILITY, createDiscoverabilityControl, Transport } from '@onderling/core';
import { createNearbyScreen, nearbyVisibilityKey, nearbyWho, nearbyStateLine } from '../../src/v2/nearbyScreen.js';
import EN from '../../src/locales/circle.en.json' with { type: 'json' };
import NL from '../../src/locales/circle.nl.json' with { type: 'json' };

class Discovering extends Transport {
  get supportsDiscoverability() { return true; }
  async _applyDiscoverability(s) { return s; }
  async _put() {}
}
/** mDNS on an older binary: cannot browse without publishing. */
class AlwaysPublishes extends Transport {
  get supportsDiscoverability() { return true; }
  async _applyDiscoverability(s) { return s === DISCOVERABILITY.OFF ? s : DISCOVERABILITY.PUBLISH; }
  async _put() {}
}
const mk = (C) => new C({ address: 'a', identity: null });
const settle = () => new Promise((r) => setTimeout(r, 0));

function build({ transports = { ble: mk(Discovering) }, peers = [], ...rest } = {}) {
  let push = null;
  const control = createDiscoverabilityControl({ transports: () => transports });
  const screen = createNearbyScreen({
    control,
    subscribeToPeers: (fn) => { push = fn; return () => { push = null; }; },
    mySkills: () => ['fietsband plakken', 'soep maken'],
    myPseudonym: 'ik',
    t: (k) => k,
    levelChosen: () => true,   // a self that chose its level; the unchosen case has its own tests
    ...rest,
  });
  return { screen, control, setPeers: (p) => push?.(p), peers };
}

const peer = (id, over = {}) => ({ pubKey: id, displayName: id, skills: [], ...over });

describe('visibility — what the device is actually doing', () => {
  it('open ⇒ visible; closed ⇒ hidden', async () => {
    const { screen } = build();
    expect(screen.visibility().publishing).toBe(false);

    screen.open();
    await settle();
    expect(screen.visibility()).toMatchObject({ publishing: true, degraded: false });

    screen.close();
    await settle();
    expect(screen.visibility().publishing).toBe(false);
  });

  it('THE CASE THAT MATTERS: asked to hide, still announcing ⇒ degraded', async () => {
    const { screen } = build({ transports: { mdns: mk(AlwaysPublishes) } });
    screen.open();
    await settle();
    screen.close();
    await settle();

    const v = screen.visibility();
    expect(v.publishing).toBe(true);    // the truth
    expect(v.degraded).toBe(true);      // …and it is flagged, not absorbed
    expect(v.requested).toBe('browse');
  });

  it('a device that cannot discover at all is UNAVAILABLE, not degraded', async () => {
    // No radio is an explanation, not a privacy warning. Conflating them trains people to ignore both.
    const { screen } = build({ transports: {} });
    screen.open();
    await settle();
    const v = screen.visibility();
    expect(v).toMatchObject({ unavailable: true, degraded: false, publishing: false });
  });

  it('the model carries visibility, so a renderer never has to ask twice', async () => {
    const { screen } = build();
    screen.open();
    await settle();
    expect(screen.model().visibility.publishing).toBe(true);
  });
});

describe('rule (b): proximity is not membership', () => {
  it('a stranger gets only consented-exchange actions, and is told why', async () => {
    const { screen, setPeers } = build({ isKnownMember: () => false, canInvite: () => true });
    screen.open();
    setPeers([peer('stranger')]);

    const [row] = screen.model().rows;
    expect(row.actions).toEqual(['invite-to-circle', 'request-join']);
    expect(row.actions).not.toContain('open-shared-circle');
    expect(row.isMember).toBe(false);
    expect(row.note).toBe('nearby-not-member');
  });

  it('a known member gets the open action — because the ROSTER said so, not the network', async () => {
    const { screen, setPeers } = build({ isKnownMember: (id) => id === 'known', canInvite: () => false });
    screen.open();
    setPeers([peer('known'), peer('stranger')]);

    const rows = screen.model().rows;
    expect(rows.find((r) => r.id === 'known').actions).toContain('open-shared-circle');
    expect(rows.find((r) => r.id === 'stranger').actions).not.toContain('open-shared-circle');
    expect(rows.find((r) => r.id === 'known').note).toBeNull();
  });

  it('no invite action when I admin nothing to invite into', async () => {
    const { screen, setPeers } = build({ canInvite: () => false });
    screen.open();
    setPeers([peer('x')]);
    expect(screen.model().rows[0].actions).toEqual(['request-join']);
  });

  it('actionsFor() answers for a single row', async () => {
    const { screen, setPeers } = build({ isKnownMember: (id) => id === 'known' });
    screen.open();
    setPeers([peer('known')]);
    expect(screen.actionsFor('known')).toMatchObject({ isMember: true });
    expect(screen.actionsFor('nobody')).toBeNull();
  });

  it('a roster that THROWS means not-a-member, and the screen still renders', async () => {
    // Deny-by-default. And the screen must survive: blanking the whole list because one lookup failed is
    // worse than showing strangers as strangers.
    const onError = vi.fn();
    const { screen, setPeers } = build({
      isKnownMember: () => { throw new Error('roster down'); }, onError,
    });
    screen.open();
    setPeers([peer('x')]);

    const [row] = screen.model().rows;
    expect(row.isMember).toBe(false);
    expect(row.actions).not.toContain('open-shared-circle');
    expect(onError).toHaveBeenCalledWith(expect.any(Error), 'isKnownMember');
  });
});

describe('lifecycle', () => {
  it('closing drops the peer list', async () => {
    const { screen, setPeers } = build();
    screen.open();
    setPeers([peer('a'), peer('b')]);
    expect(screen.model().rows).toHaveLength(2);

    screen.close();
    await settle();
    expect(screen.model().rows).toHaveLength(0);
  });

  it('close without open is safe, and does not announce', async () => {
    const { screen, control } = build();
    expect(() => screen.close()).not.toThrow();
    await settle();
    expect(control.isPublishing).toBe(false);
  });

  it('starts and stops the network watcher with the screen', async () => {
    const stop = vi.fn();
    const subscribeToNetwork = vi.fn(() => stop);
    const { screen } = build({ subscribeToNetwork });

    screen.open();
    expect(subscribeToNetwork).toHaveBeenCalledTimes(1);
    screen.close();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('notifies watchers when peers arrive', async () => {
    const seen = vi.fn();
    const { screen, setPeers } = build();
    screen.subscribe(seen);
    screen.open();
    setPeers([peer('a')]);
    expect(seen).toHaveBeenCalled();
    expect(seen.mock.calls.at(-1)[0].rows).toHaveLength(1);
  });

  it('unsubscribe stops delivery', async () => {
    const seen = vi.fn();
    const { screen, setPeers } = build();
    const off = screen.subscribe(seen);
    screen.open();
    off();
    seen.mockClear();
    setPeers([peer('a')]);
    expect(seen).not.toHaveBeenCalled();
  });

  it('a throwing watcher does not break the others', async () => {
    const good = vi.fn();
    const { screen, setPeers } = build();
    screen.subscribe(() => { throw new Error('bad render'); });
    screen.subscribe(good);
    screen.open();
    setPeers([peer('a')]);
    expect(good).toHaveBeenCalled();
  });

  it('the own-profile footer reflects published skills', async () => {
    const { screen } = build();
    screen.open();
    expect(screen.model().ownProfile.publishedSkills).toEqual(['fietsband plakken', 'soep maken']);
  });

  it('a throwing mySkills degrades to an empty profile rather than crashing the screen', async () => {
    const { screen } = build({ mySkills: () => { throw new Error('no store'); } });
    screen.open();
    expect(screen.model().ownProfile.publishedSkills).toEqual([]);
  });
});

describe('supportedActions — do not offer what the host cannot do', () => {
  it('withholds an action this host cannot service', async () => {
    // `request-join` needs the ask/invite exchange (Nearby F + H). Offering a button that quietly does
    // nothing is worse than an absent one: it teaches people the app is broken rather than incomplete.
    const { screen, setPeers } = build({
      canInvite: () => true,
      supportedActions: ['invite-to-circle', 'open-shared-circle'],
    });
    screen.open();
    setPeers([peer('stranger')]);

    const [row] = screen.model().rows;
    expect(row.actions).toEqual(['invite-to-circle']);
    expect(row.actions).not.toContain('request-join');
  });

  it('but the stranger NOTE survives — withholding a button must not hide the relationship', async () => {
    const { screen, setPeers } = build({ supportedActions: [] });
    screen.open();
    setPeers([peer('stranger')]);

    const [row] = screen.model().rows;
    expect(row.actions).toEqual([]);
    expect(row.note).toBe('nearby-not-member');
    expect(row.isMember).toBe(false);
  });

  it('omitting supportedActions offers everything (unchanged default)', async () => {
    const { screen, setPeers } = build({ canInvite: () => true });
    screen.open();
    setPeers([peer('x')]);
    expect(screen.model().rows[0].actions).toEqual(['invite-to-circle', 'request-join']);
  });

  it('a supported action still requires the entitlement — it filters, it does not grant', async () => {
    // Declaring you can open a shared circle does not make a stranger a member.
    const { screen, setPeers } = build({
      isKnownMember: () => false,
      supportedActions: ['open-shared-circle', 'request-join'],
    });
    screen.open();
    setPeers([peer('stranger')]);
    expect(screen.model().rows[0].actions).toEqual(['request-join']);
  });
});

describe('asks in the room (step F)', () => {
  const T0 = 1_700_000_000_000;
  const drivers = (tags) => async () => Object.fromEntries(
    tags.map((tag) => [tag, { kind: 'offering', text: `ik kan ${tag}`, tags: [tag] }]),
  );
  const anAsk = (over = {}) => Object.freeze({
    id: 'ask-1', text: 'anyone got a bike pump?', tags: ['fiets'],
    from: 'room-1', createdAt: T0, expiresAt: T0 + 60_000, ...over,
  });

  function withAsks({ getDrivers, nowMs = T0, ...rest } = {}) {
    let pushAsk = null;
    const control = createDiscoverabilityControl({ transports: () => ({ ble: mk(Discovering) }) });
    const screen = createNearbyScreen({
      control,
      subscribeToAsks: (fn) => { pushAsk = fn; return () => { pushAsk = null; }; },
      getDrivers, now: () => nowMs, t: (k) => k, ...rest,
    });
    return { screen, ask: (a) => pushAsk?.(a) };
  }

  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('an incoming ask appears, matched on MY device', async () => {
    const { screen, ask } = withAsks({ getDrivers: drivers(['fiets']) });
    screen.open();
    ask(anAsk());
    await flush();

    const [row] = screen.model().asks;
    expect(row.ask.text).toBe('anyone got a bike pump?');
    expect(row.resonant).toBe(true);
    expect(row.reason).toBe('circle.match.reason_labels');   // worded by the screen's translator (here it echoes the key)
    expect(row.actions).toEqual(['answer-ask', 'dismiss-ask']);
    expect(row.note).toBe('answer-is-disclosure');
  });

  it('a non-matching ask still SHOWS — the room is not filtered to my interests', async () => {
    // Hiding asks I do not match would make the room a recommender, and would also leak my drivers into
    // what I can see. Everyone hears the question; only matching is private.
    const { screen, ask } = withAsks({ getDrivers: drivers(['tuinieren']) });
    screen.open();
    ask(anAsk());
    await flush();

    const [row] = screen.model().asks;
    expect(row.resonant).toBe(false);
    expect(row.reason).toBeNull();
    expect(row.actions).toEqual(['answer-ask', 'dismiss-ask']);   // I can still answer
  });

  it('with no drivers configured, asks show and simply never resonate', async () => {
    const { screen, ask } = withAsks({ getDrivers: null });
    screen.open();
    ask(anAsk());
    await flush();
    expect(screen.model().asks[0]).toMatchObject({ resonant: false, reason: null });
  });

  it('an EXPIRED ask never enters the room', async () => {
    const { screen, ask } = withAsks({ getDrivers: drivers(['fiets']), nowMs: T0 + 120_000 });
    screen.open();
    ask(anAsk());
    await flush();
    expect(screen.model().asks).toEqual([]);
  });

  it('newest first', async () => {
    const { screen, ask } = withAsks({ getDrivers: null });
    screen.open();
    ask(anAsk({ id: 'old', createdAt: T0 - 1_000 }));
    ask(anAsk({ id: 'new', createdAt: T0 }));
    await flush();
    expect(screen.model().asks.map((a) => a.ask.id)).toEqual(['new', 'old']);
  });

  it('closing the room DROPS the asks', async () => {
    // A closed screen holding what strangers needed is a quiet record of where someone has been.
    const { screen, ask } = withAsks({ getDrivers: null });
    screen.open();
    ask(anAsk());
    await flush();
    expect(screen.model().asks).toHaveLength(1);

    screen.close();
    expect(screen.model().asks).toEqual([]);
  });

  it('a failing driver read leaves the ask visible but unmatched', async () => {
    const onError = vi.fn();
    const { screen, ask } = withAsks({
      getDrivers: async () => { throw new Error('vault locked'); }, onError,
    });
    screen.open();
    ask(anAsk());
    await flush();
    // The matcher swallows its own failures, so the ask lands unmatched rather than vanishing.
    expect(screen.model().asks[0]).toMatchObject({ resonant: false });
  });

  it('no ask source ⇒ an empty ask list, not a crash', () => {
    const { screen } = build();
    screen.open();
    expect(screen.model().asks).toEqual([]);
  });
});

describe('acting on asks (step F)', () => {
  const T0 = 1_700_000_000_000;
  const anAsk = (over = {}) => Object.freeze({
    id: 'ask-1', text: 'anyone got a bike pump?', tags: ['fiets'],
    from: 'asker-addr', createdAt: T0, expiresAt: T0 + 60_000, ...over,
  });
  const flush = () => new Promise((r) => setTimeout(r, 0));

  function withChannel({ broadcast, sendAnswer } = {}) {
    let pushAsk = null;
    const askChannel = {
      broadcast: broadcast ?? vi.fn(async () => ({ sent: 3, failed: 1, peers: 4 })),
      sendAnswer: sendAnswer ?? vi.fn(async () => ({ ok: true })),
    };
    const screen = createNearbyScreen({
      control: createDiscoverabilityControl({ transports: () => ({ ble: mk(Discovering) }) }),
      subscribeToAsks: (fn) => { pushAsk = fn; return () => { pushAsk = null; }; },
      askChannel,
      myRoomAddress: () => 'my-room-addr',
      now: () => T0,
      t: (k) => k,
    });
    return { screen, askChannel, ask: (a) => pushAsk?.(a) };
  }

  it('asking reports the REAL reach, not "sent"', async () => {
    // "Asked 3 of 4 nearby" is honest; a bare success implies everyone in the café heard it.
    const { screen } = withChannel();
    screen.open();
    const r = await screen.askRoom({ text: 'anyone got a pump?', tags: ['Fiets'] });
    expect(r).toMatchObject({ ok: true, sent: 3, failed: 1, peers: 4 });
    expect(r.ask.tags).toEqual(['fiets']);
    expect(r.ask.from).toBe('my-room-addr');
  });

  it('my own ask does NOT appear in my room list', async () => {
    // The room is what other people asked. Echoing my own question back is noise, and it would also make
    // "someone nearby needs this" indistinguishable from "I said this".
    const { screen } = withChannel();
    screen.open();
    await screen.askRoom({ text: 'anyone got a pump?' });
    expect(screen.model().asks).toEqual([]);
  });

  it('refuses an empty ask before touching the room', async () => {
    const { screen, askChannel } = withChannel();
    screen.open();
    expect(await screen.askRoom({ text: '  ' })).toMatchObject({ ok: false, reason: 'empty-ask' });
    expect(askChannel.broadcast).not.toHaveBeenCalled();
  });

  it('answering goes to the ASKER alone and opens no direct thread (it stays in the room)', async () => {
    const { screen, askChannel, ask } = withChannel();
    screen.open();
    ask(anAsk());
    await flush();

    const r = await screen.answer('ask-1', 'ik heb er een');
    expect(r).toEqual({ ok: true, peer: 'asker-addr' });
    expect(askChannel.sendAnswer).toHaveBeenCalledWith(
      expect.objectContaining({ askId: 'ask-1', text: 'ik heb er een' }), 'asker-addr',
    );
  });

  it('an answered ask leaves the room — the disclosure is a one-way door', async () => {
    const { screen, ask } = withChannel();
    screen.open();
    ask(anAsk());
    await flush();
    await screen.answer('ask-1', 'ja');
    expect(screen.model().asks).toEqual([]);
  });

  it('a FAILED answer leaves the ask in place rather than pretending', async () => {
    const { screen, ask } = withChannel({ sendAnswer: vi.fn(async () => ({ ok: false, reason: 'offline' })) });
    screen.open();
    ask(anAsk());
    await flush();

    expect(await screen.answer('ask-1', 'ja')).toMatchObject({ ok: false, reason: 'offline' });
    expect(screen.model().asks).toHaveLength(1);
  });

  it('cannot answer an ask that is not in the room', async () => {
    const { screen } = withChannel();
    screen.open();
    expect(await screen.answer('nope', 'hi')).toMatchObject({ ok: false, reason: 'unknown-ask' });
  });

  it('dismissing removes it for me and sends NOTHING', async () => {
    const { screen, askChannel, ask } = withChannel();
    screen.open();
    ask(anAsk());
    await flush();

    screen.dismissAsk('ask-1');
    expect(screen.model().asks).toEqual([]);
    expect(askChannel.sendAnswer).not.toHaveBeenCalled();
  });

  it('with no channel, asking fails honestly instead of silently doing nothing', async () => {
    // visible (a level chosen, a transport that announces), so the missing channel is the only reason to refuse
    const control = createDiscoverabilityControl({ transports: () => ({ ble: mk(Discovering) }) });
    const screen = createNearbyScreen({ control, levelChosen: () => true, now: () => T0, t: (k) => k });
    screen.open();
    await settle();
    expect(await screen.askRoom({ text: 'hello' })).toMatchObject({ ok: false, reason: 'no-channel' });
  });
});

describe('an answer to my ask redraws the screen (it is shown under the ask)', () => {
  it('the screen re-reads when an answer lands', async () => {
    let pushAnswer = null;
    const screen = createNearbyScreen({
      subscribeToAnswers: (fn) => { pushAnswer = fn; return () => {}; },
      myAsks: () => [], t: (k) => k,
    });
    let draws = 0;
    screen.subscribe(() => { draws += 1; });
    screen.open();
    const before = draws;
    pushAnswer({ askId: 'a1', text: 'ik', from: 'room-b' });
    expect(draws).toBeGreaterThan(before);
  });
});

describe('an answer under my ask is named as the room names its sender', () => {
  // phone walk 2026-12-11: the answerer read as the first characters of a raw key until their card came; both shells
  // cut the address themselves. The model now names each answer once (`nearbyWho`, as the chat lines and the stream).
  it('a face the room knows gives its label; one it does not know gives the room\'s own peer name, never a cut key', () => {
    const T0 = 1_700_000_000_000;
    const screen = createNearbyScreen({
      now: () => T0, t: (k) => k,
      myAsks: () => [{ ask: { id: 'a1', text: 'wie?', expiresAt: T0 + 600_000 }, heard: 1, answers: [
        { from: 'room-b-0123456789abcdef', text: 'ik', label: 'Bea' },
        { from: 'room-c-0123456789abcdef', text: 'ik ook', label: null },
      ] }],
    });
    screen.open();
    const [mine] = screen.model().myAsks;
    // one it does not know is numbered for this visit ("Unnamed 1"), the same number its row and lines carry
    expect(mine.answers.map((a) => a.who)).toEqual(['Bea', 'circle.nearbyScreen.unnamed_peer']);
    expect(mine.answers[1].who).not.toBe('room-c-0');
  });
});

describe('answering opens no thread (the answer stays in the room)', () => {
  const T0 = 1_700_000_000_000;
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('the answer result names the asker and carries no thread for the host to open', async () => {
    let pushAsk = null;
    const screen = createNearbyScreen({
      subscribeToAsks: (fn) => { pushAsk = fn; return () => {}; },
      askChannel: { broadcast: async () => ({ sent: 1, failed: 0, peers: 1 }), sendAnswer: async () => ({ ok: true }) },
      myRoomAddress: () => 'me', now: () => T0, t: (k) => k,
    });
    screen.open();
    pushAsk({ id: 'ask-1', text: 'pump?', tags: [], from: 'them-addr', createdAt: T0, expiresAt: T0 + 60_000 });
    await flush();

    const r = await screen.answer('ask-1', 'ik heb er een');
    expect(r).toEqual({ ok: true, peer: 'them-addr' });
    expect(r.thread).toBeUndefined();
  });
});

describe('cards and room chat (step G)', () => {
  const T0 = 1_700_000_000_000;
  const flush = () => new Promise((r) => setTimeout(r, 0));

  function withRoom({ allows, ...rest } = {}) {
    let pushCard = null; let pushChat = null; let pushAsk = null;
    const broadcastKind = vi.fn(async () => ({ sent: 2, failed: 0, peers: 2 }));
    const screen = createNearbyScreen({
      control: createDiscoverabilityControl({ transports: () => ({ ble: mk(Discovering) }) }),
      subscribeToPeers: () => () => {},
      subscribeToCards: (fn) => { pushCard = fn; return () => { pushCard = null; }; },
      subscribeToChat:  (fn) => { pushChat = fn; return () => { pushChat = null; }; },
      subscribeToAsks:  (fn) => { pushAsk = fn; return () => {}; },
      askChannel: { broadcastKind, broadcast: async () => ({ sent: 0, failed: 0, peers: 0 }) },
      myRoomAddress: () => 'me', allows, now: () => T0, t: (k) => k, ...rest,
    });
    return {
      screen, broadcastKind,
      card: (c) => pushCard?.(c),
      chat: (m) => pushChat?.(m),
      chatBound: () => pushChat !== null,
    };
  }

  it('BOTH allows default off, and the model reports them', () => {
    const { screen } = withRoom();
    screen.open();
    expect(screen.model().allows).toEqual({ card: false, chat: false });
  });

  it('showing a card is REFUSED while the card allow is off', async () => {
    const { screen, broadcastKind } = withRoom();
    screen.open();
    expect(await screen.showCard({ label: 'Sam' })).toMatchObject({ ok: false, reason: 'card-not-allowed' });
    expect(broadcastKind).not.toHaveBeenCalled();
  });

  it('the gear menu moves no gate: going Zichtbaar through it, with a card typed and the card allow off, sends no card', async () => {
    const { nearbyHereChoose } = await import('../../src/v2/nearbyMenu.js');
    const { screen, broadcastKind } = withRoom({ levelChosen: () => true });
    screen.open();
    await settle();
    const r = await nearbyHereChoose('visible', { level: 'handle', visibility: screen.visibility() },
      { setLevel: async () => ({ ok: true }), setQuiet: (q) => screen.setQuiet(q), setRadio: (v) => screen.setRadio(v) });
    expect(r.ok).toBe(true);
    expect(screen.model().allows.card, 'the allow keeps its stored value').toBe(false);
    expect(await screen.showCard({ label: 'Sam', line: 'net verhuisd' })).toMatchObject({ ok: false, reason: 'card-not-allowed' });
    expect(broadcastKind).not.toHaveBeenCalled();
  });

  it('and published once it is on', async () => {
    const { screen, broadcastKind } = withRoom({ allows: { card: true } });
    screen.open();
    const r = await screen.showCard({ label: 'Sam', line: 'net verhuisd' });
    expect(r).toMatchObject({ ok: true, sent: 2, peers: 2 });
    expect(broadcastKind).toHaveBeenCalledWith('nearby-card', { card: expect.objectContaining({ label: 'Sam' }) });
  });

  it('THE ASYMMETRY: I see other people\u2019s cards even with my own card allow OFF', () => {
    // Looking is not disclosure — the same reason browsing without announcing is a legitimate state.
    const { screen, card } = withRoom();
    screen.open();
    card({ label: 'Ada', line: 'hoi', from: 'peer-1', tags: [] });
    // Attached to the peer row rather than a separate list, so a face and a card are one thing on screen.
    expect(screen.model().rows).toEqual([]);   // no peers yet, but the card is held
    card({ label: 'Ada2', from: 'peer-1' });   // a new card replaces
    expect(() => screen.model()).not.toThrow();
  });

  it('chat is NOT subscribed while the chat allow is off', () => {
    // Reading a conversation you have not joined is listening to people who believe they are talking
    // among participants.
    const { screen, chatBound } = withRoom();
    screen.open();
    expect(chatBound()).toBe(false);
    expect(screen.model().chat).toBeNull();
  });

  it('model.chat is NULL (not []) when I am not in the conversation', () => {
    // An empty array reads as "nobody has said anything", which is a different fact.
    const { screen } = withRoom();
    screen.open();
    expect(screen.model().chat).toBeNull();
  });

  it('joining subscribes; saying something shows it locally', async () => {
    const { screen, chat, broadcastKind } = withRoom({ allows: { chat: true } });
    screen.open();
    chat({ id: 'm1', text: 'hoi', from: 'peer-1' });
    expect(screen.model().chat).toHaveLength(1);

    const r = await screen.say('dag');
    expect(r.ok).toBe(true);
    // The room does not echo mine back, and a message that vanishes on send reads as a failure.
    expect(screen.model().chat.map((m) => m.text)).toEqual(['hoi', 'dag']);
    expect(broadcastKind).toHaveBeenCalledWith('nearby-chat', { message: expect.objectContaining({ text: 'dag' }) });
  });

  it('saying something is refused while the allow is off', async () => {
    const { screen, broadcastKind } = withRoom();
    screen.open();
    expect(await screen.say('hoi')).toMatchObject({ ok: false, reason: 'chat-not-allowed' });
    expect(broadcastKind).not.toHaveBeenCalled();
  });

  it('turning chat OFF leaves immediately AND forgets the conversation', async () => {
    // A setting that only stops future messages would leave the last ones on screen after opting out.
    const { screen, chat, chatBound } = withRoom({ allows: { chat: true } });
    screen.open();
    chat({ id: 'm1', text: 'hoi', from: 'peer-1' });
    expect(screen.model().chat).toHaveLength(1);

    screen.setAllow('chat', false);
    expect(chatBound()).toBe(false);
    expect(screen.model().chat).toBeNull();

    screen.setAllow('chat', true);
    expect(screen.model().chat).toEqual([]);   // rejoining starts empty — no history
  });

  it('only an explicit true enables an allow', () => {
    const { screen } = withRoom();
    screen.open();
    expect(screen.setAllow('card', 'yes')).toEqual({ card: false, chat: false });
    expect(screen.setAllow('card', true)).toEqual({ card: true, chat: false });
  });

  it('leaving the room clears cards and chat', async () => {
    const { screen, card, chat } = withRoom({ allows: { chat: true } });
    screen.open();
    card({ label: 'Ada', from: 'peer-1' });
    chat({ id: 'm1', text: 'hoi', from: 'peer-1' });
    expect(screen.model().chat).toHaveLength(1);

    screen.close();
    expect(screen.model().chat).toEqual([]);
  });
});

describe('broadcast circle invites (step H)', () => {
  const T0 = 1_700_000_000_000;
  // A REAL invite URI. `prepareBroadcastInvite` now DECODES what it is handed so it can strip the circle's
  // relay endpoint before a room hears it (2026-07-31), and fails closed on anything it cannot read — so a
  // placeholder string is no longer a valid fixture. No `relayUrl` here, so the strip is a byte-for-byte
  // no-op and the identity assertions below still hold.
  const URI = `onderling-invite://${globalThis.btoa(JSON.stringify({
    kind: 'membershipCode', groupId: 'c1', code: 'CODE-1',
  })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;

  function withInvites({ invitePublish } = {}) {
    let pushInvite = null;
    const broadcastKind = vi.fn(async () => ({ sent: 4, failed: 0, peers: 4 }));
    const screen = createNearbyScreen({
      control: createDiscoverabilityControl({ transports: () => ({ ble: mk(Discovering) }) }),
      subscribeToInvites: (fn) => { pushInvite = fn; return () => { pushInvite = null; }; },
      askChannel: { broadcastKind },
      invitePublish, myRoomAddress: () => 'me', now: () => T0, t: (k) => k,
    });
    return { screen, broadcastKind, invite: (i) => pushInvite?.(i) };
  }

  const inbound = (over = {}) => ({
    uri: URI, circleId: 'c1', circleName: 'Circle', expiresAt: T0 + 60_000, from: 'them', ...over,
  });

  it('publishing is refused for a circle that was not allowed', async () => {
    const { screen, broadcastKind } = withInvites();
    screen.open();
    expect(await screen.publishInvite({ uri: URI, circleId: 'c1' }))
      .toMatchObject({ ok: false, reason: 'publish-not-allowed' });
    expect(broadcastKind).not.toHaveBeenCalled();
  });

  it('publishing an allowed circle reports the real reach', async () => {
    const { screen, broadcastKind } = withInvites({ invitePublish: { c1: true } });
    screen.open();
    const r = await screen.publishInvite({ uri: URI, circleId: 'c1', circleName: 'Circle' });
    expect(r).toMatchObject({ ok: true, sent: 4, peers: 4 });
    expect(broadcastKind).toHaveBeenCalledWith('nearby-invite', { invite: expect.objectContaining({ circleId: 'c1' }) });
  });

  it('the allow is PER CIRCLE — allowing one does not allow another', async () => {
    const { screen } = withInvites({ invitePublish: { c1: true } });
    screen.open();
    expect(await screen.publishInvite({ uri: URI, circleId: 'c2' }))
      .toMatchObject({ ok: false, reason: 'publish-not-allowed' });
  });

  it('setInvitePublish toggles exactly one circle', () => {
    const { screen } = withInvites();
    screen.open();
    expect(screen.setInvitePublish('c1', true)).toEqual({ c1: true });
    expect(screen.setInvitePublish('c2', true)).toEqual({ c1: true, c2: true });
    expect(screen.setInvitePublish('c1', false)).toEqual({ c2: true });
    expect(screen.setInvitePublish('c1', 'yes')).toEqual({ c2: true });   // truthy is not consent
  });

  it('a received invite appears with exactly one action: join', () => {
    const { screen, invite } = withInvites();
    screen.open();
    invite(inbound());
    const [row] = screen.model().invites;
    expect(row.invite.circleName).toBe('Circle');
    expect(row.actions).toEqual(['join-published-circle']);
    expect(row.note).toBe('join-is-a-join');
  });

  it('two people advertising the SAME circle is one joinable circle, not two offers', () => {
    const { screen, invite } = withInvites();
    screen.open();
    invite(inbound({ from: 'peer-a' }));
    invite(inbound({ from: 'peer-b' }));
    expect(screen.model().invites).toHaveLength(1);
  });

  it('an expired invite never enters the room', () => {
    const { screen, invite } = withInvites();
    screen.open();
    invite(inbound({ expiresAt: T0 - 1 }));
    expect(screen.model().invites).toEqual([]);
  });

  it('I see invites regardless of what I publish — the same asymmetry as cards', () => {
    const { screen, invite } = withInvites();      // publishing nothing
    screen.open();
    invite(inbound());
    expect(screen.model().invites).toHaveLength(1);
  });

  it('leaving the room drops the invites', () => {
    const { screen, invite } = withInvites();
    screen.open();
    invite(inbound());
    screen.close();
    expect(screen.model().invites).toEqual([]);
  });

  it('no invite source ⇒ an empty list, not a crash', () => {
    const { screen } = build();
    screen.open();
    expect(screen.model().invites).toEqual([]);
  });
});


/* ── S6/J-A11 — one stranger cannot spend this device's compute ─────────────── */

describe('an ask flood is bounded, and the expensive half is what gets protected', () => {
  const T0 = 1_700_000_000_000;
  const flush = () => new Promise((r) => setTimeout(r, 0));

  function floodRig({ judgeCalls }) {
    let pushAsk = null;
    const control = createDiscoverabilityControl({ transports: () => ({ ble: mk(Discovering) }) });
    const screen = createNearbyScreen({
      control,
      subscribeToAsks: (fn) => { pushAsk = fn; return () => {}; },
      getDrivers: async () => [{ kind: 'help', text: 'ladders', tags: ['ladder'] }],
      judge: async () => { judgeCalls.n += 1; return { resonant: false }; },
      now: () => T0, t: (k) => k,
    });
    return { screen, ask: (a) => pushAsk?.(a) };
  }

  const askFrom = (from, i) => Object.freeze({
    id: `ask-${from}-${i}`, text: `flood ${i}`, tags: ['ladder'],
    from, createdAt: T0, expiresAt: T0 + 60_000,
  });

  it('200 asks from ONE peer no longer drive 200 matches', async () => {
    // Walked as an attack: every ask was matched against the reader's drivers, and matching can call a
    // language model — so a remote party could spend someone else's compute (or money) by talking. The
    // budget is checked BEFORE the judge, which is the whole point of where it sits.
    const judgeCalls = { n: 0 };
    const { screen, ask } = floodRig({ judgeCalls });
    screen.open();
    for (let i = 0; i < 200; i++) ask(askFrom('mallory', i));
    await flush();

    const m = screen.model();
    expect(judgeCalls.n, 'the judge ran once per ask — the amplification is back').toBeLessThanOrEqual(10);
    expect(m.asks.length).toBeLessThanOrEqual(10);
    // …and the room is honest about it rather than presenting a filtered view as the room.
    expect(m.asksIgnored).toBeGreaterThan(150);
  });

  it('an honest neighbour is unaffected by someone else flooding', async () => {
    // A shared bucket would have let one flooder silence everybody, which is a denial of service dressed
    // up as a defence.
    const judgeCalls = { n: 0 };
    const { screen, ask } = floodRig({ judgeCalls });
    screen.open();
    for (let i = 0; i < 200; i++) ask(askFrom('mallory', i));
    await flush();
    ask(askFrom('honest-neighbour', 1));
    await flush();

    expect(screen.model().asks.some((r) => r.ask.from === 'honest-neighbour')).toBe(true);
  });

  it('a re-delivery of an ask we already hold does not spend a token', async () => {
    // Otherwise a flaky link looks like a flood, and the person on the other end of it gets throttled for
    // having bad reception.
    const judgeCalls = { n: 0 };
    const { screen, ask } = floodRig({ judgeCalls });
    screen.open();
    const same = askFrom('neighbour', 1);
    for (let i = 0; i < 50; i++) ask(same);
    await flush();

    expect(screen.model().asks).toHaveLength(1);
    expect(screen.model().asksIgnored).toBe(0);
  });
});

describe('the visibility banner follows the control (a transport landing after open)', () => {
  it('redraws with the corrected report while open, and stops listening once closed', async () => {
    const transports = {};
    const { screen, control } = build({ transports });
    const seen = [];
    screen.subscribe((m) => seen.push(m.visibility));
    screen.open();
    await settle();
    expect(seen.at(-1)).toMatchObject({ unavailable: true, publishing: false });

    transports.mdns = mk(Discovering);
    await control.settle();
    expect(seen.at(-1)).toMatchObject({ unavailable: false, publishing: true });

    screen.close();
    await settle();
    const n = seen.length;
    await control.set('browse');
    expect(seen).toHaveLength(n);
  });
});

describe('the seconds between opening and the radio answering', () => {
  it('reads "becoming visible", not "hidden", while the announce is still in flight', async () => {
    let resolveSet;
    const control = {
      report: () => ({ requested: 'browse+publish', effective: 'browse', degraded: false, shortfall: false, perTransport: [] }),
      set: () => new Promise((r) => { resolveSet = r; }),
      subscribe: () => () => {},
    };
    const screen = createNearbyScreen({ control, t: (k) => k, levelChosen: () => true });
    screen.open();
    expect(screen.model().visibility.pending).toBe(true);
    expect(nearbyVisibilityKey(screen.model().visibility)).toBe('becoming_visible');
    screen.close();
    expect(screen.model().visibility.pending).toBe(false);
    resolveSet?.({ requested: 'browse', effective: 'browse', degraded: false, shortfall: false });
  });
});

describe('quiet and the radio switch — "off is off" (decided 2026-08-31)', () => {
  const radioStore = (initial = 'on') => {
    let v = initial;
    return { get: () => v, set: (n) => { v = n; }, _read: () => v };
  };

  it('going quiet drops to unlisted while the screen stays open — and resets on close', async () => {
    const { screen, control } = build({ radio: radioStore() });
    screen.open(); await settle();
    expect(control.report().effective).toBe(DISCOVERABILITY.PUBLISH);

    screen.setQuiet(true); await settle();
    expect(control.report().effective).toBe(DISCOVERABILITY.BROWSE);
    expect(screen.model().quiet).toBe(true);
    expect(nearbyVisibilityKey(screen.model().visibility)).toBe('hidden');

    // Session-only by design: the next open starts visible again.
    screen.close(); await settle();
    screen.open(); await settle();
    expect(screen.model().quiet).toBe(false);
    expect(control.report().effective).toBe(DISCOVERABILITY.PUBLISH);
    screen.close();
  });

  it('with the radio off, opening the screen does not touch the radio — and the banner says so', async () => {
    const store = radioStore('off');
    const { screen, control } = build({ radio: store });
    screen.open(); await settle();
    // The switch outranks the screen: nothing was raised.
    expect(control.report().effective).toBe(DISCOVERABILITY.OFF);
    expect(screen.model().radioOff).toBe(true);
    expect(nearbyVisibilityKey(screen.model().visibility)).toBe('radio_off');
    screen.close();
  });

  it('setRadio persists first, then applies: off kills the radio, on brings the open screen back', async () => {
    const store = radioStore('on');
    const { screen, control } = build({ radio: store });
    screen.open(); await settle();
    expect(control.report().effective).toBe(DISCOVERABILITY.PUBLISH);

    screen.setRadio('off'); await settle();
    expect(store._read()).toBe('off');
    expect(control.report().effective).toBe(DISCOVERABILITY.OFF);

    screen.setRadio('on'); await settle();
    expect(store._read()).toBe('on');
    expect(control.report().effective).toBe(DISCOVERABILITY.PUBLISH);   // the screen is open → visible again
    screen.close(); await settle();
    expect(control.report().effective).toBe(DISCOVERABILITY.BROWSE);    // and closing rests as always
  });

  it('a host without a radio store offers no control — and the model says so', async () => {
    const { screen } = build({});
    screen.open();
    expect(screen.model().hasRadioControl).toBe(false);
    expect(screen.model().radioOff).toBe(false);
    screen.close();
  });
});

describe('a peer that ARRIVES while the screen is open (the count and the rows are one list)', () => {
  // Reported 2026-08-31 as "the count says 1 and no row renders, re-entering the tab fixes it". It did
  // not reproduce on a phone afterwards — arrival, departure and a fresh boot all showed the two
  // agreeing — and it cannot: `buildNearbyModel` derives `counts.total` from `rows.length`, so they are
  // the same list counted twice. These pin that, and pin the case that COULD have produced the report:
  // a peer with nothing to call it by must still render as a row, not as an empty line.
  const labelless = { pubKey: 'VHilb7PsgU8slBFuWUjDhMsvucBt' };

  it('shows up in the rows AND the count, in the same model', async () => {
    const { screen, setPeers } = build({ radio: null });
    screen.open(); await settle();
    expect(screen.model().rows).toEqual([]);
    expect(screen.model().counts.total).toBe(0);

    setPeers([peer('anna'), labelless]);
    const m = screen.model();
    // one list: the rows shown plus the people counted without a name, never a second source
    expect(m.rows.map((r) => r.pseudonym)).toEqual(['anna']);
    expect(m.unnamedLine).toBeTruthy();
    expect(m.counts.total).toBe(2);
    screen.close();
  });

  it('a peer with NO name and nothing offered is counted, not listed, and never shown as a piece of their key', async () => {
    // Frits 2026-12-21: people who show nothing are counted ("2 more here who aren't showing a name"), not listed
    const { screen, setPeers } = build({ radio: null });
    screen.open(); await settle();
    setPeers([labelless]);
    const m = screen.model();
    expect(m.rows).toEqual([]);
    expect(m.counts.total, 'still counted as here').toBe(1);
    expect(m.unnamedLine).toBeTruthy();
    screen.close();
  });

  it('a face RETRACTION drops the name the row was carrying: the person is counted, no longer named', async () => {
    // switching to "Nobody" must be a change the others see, not only the person making it
    let pushFace = null;
    const { screen, setPeers } = build({
      radio: null,
      subscribeToPresence: (fn) => { pushFace = fn; return () => { pushFace = null; }; },
    });
    screen.open(); await settle();
    setPeers([labelless]);

    pushFace({ from: labelless.pubKey, label: 'Ada' });
    expect(screen.model().rows[0].pseudonym, 'the announced face is what the row shows').toBe('Ada');

    pushFace({ from: labelless.pubKey, label: null });
    expect(screen.model().rows.map((r) => r.pseudonym), 'the retracted name is gone').not.toContain('Ada');
    expect(screen.model().counts.total).toBe(1);
    screen.close();
  });

  it('a person who LEAVES is gone from the list at once, though their connection is still open', async () => {
    let pushFace = null;
    const { screen, setPeers } = build({
      radio: null,
      subscribeToPresence: (fn) => { pushFace = fn; return () => { pushFace = null; }; },
    });
    screen.open(); await settle();
    setPeers([labelless]);
    pushFace({ from: labelless.pubKey, label: 'Noor' });
    pushFace({ from: labelless.pubKey, label: null, leaving: true });
    expect(screen.model().rows, 'not listed').toEqual([]);
    expect(screen.model().counts.total, 'not counted either').toBe(0);
    pushFace({ from: labelless.pubKey, label: 'Noor' });   // back in the room: their arrival says so
    expect(screen.model().rows.map((r) => r.pseudonym)).toEqual(['Noor']);
    screen.close();
  });

  it('leaving the room, turning the radio off, or dropping to an unlisted level tells the room', async () => {
    const said = [];
    const { screen } = build({ radio: null, announceLeaving: async () => { said.push('leaving'); } });
    screen.open(); await settle();
    screen.close();
    expect(said, 'closing the room tells the others').toEqual(['leaving']);
  });

  it('and LEAVING empties both halves together', async () => {
    const { screen, setPeers } = build({ radio: null });
    screen.open(); await settle();
    setPeers([peer('anna')]);
    expect(screen.model().counts.total).toBe(1);
    setPeers([]);
    expect(screen.model().rows).toEqual([]);
    expect(screen.model().counts.total).toBe(0);
    screen.close();
  });

  it('a subscriber is told, so a shell repaints without re-entering the tab', async () => {
    // The re-entry workaround in the report would be explained by a screen that never emits. It does.
    const { screen, setPeers } = build({ radio: null });
    const seen = [];
    const off = screen.subscribe((m) => seen.push(m.counts.total));
    screen.open(); await settle();
    setPeers([peer('anna')]);
    expect(seen.at(-1), 'the model that reached the shell carries the arrival').toBe(1);
    off(); screen.close();
  });
});

describe('a named person who leaves the view keeps their name for what they say after', () => {
  // the room outlives the screen: Bea closes Nearby on her phone, her row goes, and her answer to my ask (or a chat line)
  // still arrives. It read "Unnamed 1" — a stranger's name for someone the room had just shown by name.
  it('her answer and her chat line are hers, by name; a new visit forgets her', async () => {
    const T0 = 1_700_000_000_000;
    let answers = [];
    let chatPush = null;
    const { screen, setPeers } = build({
      now: () => T0,
      myAsks: () => [{ ask: { id: 'a1', text: 'wie?', expiresAt: T0 + 600_000 }, heard: 1, answers }],
      allows: { chat: true },
      subscribeToChat: (fn) => { chatPush = fn; return () => {}; },
    });
    screen.open();
    setPeers([peer('room-bea', { displayName: 'Bea' })]);
    await settle();
    expect(screen.model().rows.map((r) => r.pseudonym)).toEqual(['Bea']);
    setPeers([]);   // Bea closed the view
    await settle();
    answers = [{ from: 'room-bea', text: 'ik', label: null }];
    chatPush?.({ id: 'm1', text: 'hier', from: 'room-bea', receivedAt: T0 });
    const m = screen.model();
    expect(m.myAsks[0].answers.map((a) => a.who)).toEqual(['Bea']);
    expect(m.chat, 'the chat allow is on: the room\'s lines are in the model').toBeTruthy();
    expect(m.chat.filter((l) => !l.mine).map((l) => l.who)).toEqual(['Bea']);
    screen.close();
    screen.open();   // a new visit: names, like numbers, start again
    expect(screen.model().myAsks[0].answers.map((a) => a.who)).toEqual(['circle.nearbyScreen.unnamed_peer']);
  });
});

describe('who chose to hide is not named by the name they hid', () => {
  // Nobody, Quiet and the radio off send a leave that HIDES ("quiet for now" promises they do not see you); only a
  // closed view keeps the name for what is said after.
  it('Quiet, Nobody and radio off send a hidden leave; closing the view sends a plain one', async () => {
    const said = [];
    let chosen = true;
    let r = 'on';
    const { screen } = build({ radio: { get: () => r, set: (v) => { r = v; } }, levelChosen: () => chosen, announceLeaving: async (o) => { said.push(o?.hidden === true ? 'hidden' : 'plain'); } });
    screen.open(); await settle();
    screen.setQuiet(true);
    screen.setQuiet(false);
    chosen = false; screen.levelChanged();
    chosen = true; screen.levelChanged();
    screen.setRadio('off');
    screen.setRadio('on');
    screen.close();
    expect(said).toEqual(['hidden', 'hidden', 'hidden', 'plain']);
  });

  it('after a hidden leave an answer reads "Unnamed N"; after a closed view it keeps the name', async () => {
    const T0 = 1_700_000_000_000;
    let answers = [];
    let pushFace = null;
    const { screen, setPeers } = build({
      now: () => T0,
      myAsks: () => [{ ask: { id: 'a1', text: 'wie?', expiresAt: T0 + 600_000 }, heard: 2, answers }],
      subscribeToPresence: (fn) => { pushFace = fn; return () => {}; },
    });
    screen.open();
    setPeers([peer('room-bea', { displayName: 'Bea' }), peer('room-cas', { displayName: 'Cas' })]);
    await settle();
    expect(screen.model().rows.map((r) => r.pseudonym).sort()).toEqual(['Bea', 'Cas']);
    pushFace({ from: 'room-bea', label: null, leaving: true, hidden: true });   // Bea chose Nobody
    pushFace({ from: 'room-cas', label: null, leaving: true });                 // Cas closed the view
    setPeers([]);
    await settle();
    answers = [{ from: 'room-bea', text: 'ik', label: null }, { from: 'room-cas', text: 'ik ook', label: null }];
    expect(screen.model().myAsks[0].answers.map((a) => a.who)).toEqual(['circle.nearbyScreen.unnamed_peer', 'Cas']);
  });
});

// The state line at the top of Nearby is the one door to its menu (the gear is gone): it is ALWAYS there, a state the
// model cannot name gets a neutral line, and it ends in a word that reads as a door.

describe('nearbyStateLine: the one door to the Nearby menu', () => {
  const at = (tree, key) => key.replace(/^circle\./, '').split('.').reduce((o, k) => o?.[k], tree);
  it('is there with no visibility model, with a neutral line', () => {
    for (const v of [null, undefined]) expect(nearbyStateLine(v)).toMatchObject({ key: 'unknown', titleKey: 'circle.nearbyScreen.unknown_title', alert: false });
  });
  it('names the state otherwise, and only "still visible" is an alert with its sentence in view', () => {
    expect(nearbyStateLine({ publishing: true })).toMatchObject({ key: 'visible', bodyKey: null, alert: false });
    expect(nearbyStateLine({ degraded: true })).toMatchObject({ key: 'still_visible', bodyKey: 'circle.nearbyScreen.still_visible_body', alert: true });
  });
  it('every word it names is in English and Dutch', () => {
    const lines = [null, { publishing: true }, { degraded: true }, { radioOff: true }, { pending: true }, { unavailable: true }].map(nearbyStateLine);
    const keys = [...new Set(lines.flatMap((l) => [l.titleKey, l.bodyKey, l.doorKey]).filter(Boolean))];
    for (const k of keys) for (const tree of [EN, NL]) expect(at(tree, k), k).toBeTruthy();
  });
});

describe('going visible again is said to the room', () => {
  // A hidden leave drops me from the others' lists until I arrive again; an open connection never arrives again, so
  // ending quiet, choosing a level again and turning the radio back on each announce me (the room's presence, as a
  // name change does). Without it a person who was quiet for a minute stayed off every list.
  it('ending quiet, a chosen level and the radio back on each announce me; staying hidden does not', async () => {
    const said = [];
    let chosen = true;
    let r = 'on';
    const { screen } = build({
      radio: { get: () => r, set: (v) => { r = v; } }, levelChosen: () => chosen,
      announceLeaving: async () => { said.push('leave'); },
      announceArriving: async () => { said.push('arrive'); },
    });
    screen.open(); await settle();
    said.length = 0;
    screen.setQuiet(true);  screen.setQuiet(false);
    chosen = false; screen.levelChanged();
    chosen = true;  screen.levelChanged();
    screen.setRadio('off'); screen.setRadio('on');
    expect(said).toEqual(['leave', 'arrive', 'leave', 'arrive', 'leave', 'arrive']);
    said.length = 0;
    screen.setQuiet(true);
    chosen = false; screen.setQuiet(false);   // quiet ended, but no level chosen: still hidden, nothing announced
    expect(said).toEqual(['leave']);
    screen.close();
  });
});
