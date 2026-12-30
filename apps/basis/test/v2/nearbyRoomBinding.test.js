/**
 * The room binding — two devices on one fake wire. What the shells never had: an ask that actually
 * reaches the other device, an answer that comes back, a card, a chat line, an invite — each validated
 * by the module that owns it, `from` taken from the wire.
 */
import { describe, it, expect, vi } from 'vitest';
import { createNearbyRoomBinding, NEARBY_ROOM_SUBTYPES, faceNoticeFor, readReach, reachCardMessage, reachShareNotice, announceInviteText } from '../../src/v2/nearbyRoomBinding.js';
import { encodeContactCard } from '@onderling-app/pinboard/lib/contactCard';
import { createNearbyScreen } from '../../src/v2/nearbyScreen.js';
import { createAsk, answerAsk } from '../../src/v2/nearbyAsks.js';
import { createCard, createChatMessage, roomAllows } from '../../src/v2/nearbyRoom.js';
import { prepareBroadcastInvite } from '../../src/v2/nearbyInvites.js';
import { makeReceiptSender } from '../../src/v2/deliverySettings.js';
import { encodeInviteUri } from '@onderling/core';

const T0 = 1_700_000_000_000;
const INVITE_URI = encodeInviteUri({ groupId: 'c1', code: 'abc', expiresAt: T0 + 60_000, adminPeerAddr: 'a', relayUrl: 'wss://relay.example' });
const now = () => T0;
const tick = () => new Promise((r) => setTimeout(r, 0));
// two people's own keys (what a card names) and the card each hands out
const A_SELF = 'A-self-key-0000000000000000000000000000000000';
const B_SELF = 'B-self-key-0000000000000000000000000000000000';
// a stand-in signature: short like a real one, and it changes with the key and with every character signed
const fakeSig = (key, message) => { let h = 5381; for (const ch of `${key}|${message}`) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0; return `sig-${h.toString(36)}`; };
const verify = (message, sig, key) => sig === fakeSig(key, message);
const cardOf = (key) => `onderling-contact://${encodeContactCard({ webid: key, pubKey: key, displayName: 'Naam', peerAddr: key, relays: ['wss://relay.test'] })}`;

/** Two bindings whose sends land on each other — the wire stamps `from` with the SENDER's address. */
function pair() {
  const nodes = {};
  const make = (addr, other) => createNearbyRoomBinding({
    sendPeerMessage: async (to, payload) => { nodes[to]?.onPeerMessage(addr, JSON.parse(JSON.stringify(payload))); },
    listPeers: () => [{ pubKey: other }],
    myAddress: () => addr,
    now,
  });
  nodes.a = make('a', 'b');
  nodes.b = make('b', 'a');
  return nodes;
}

describe('an ask crosses, and the answer comes back', () => {
  it('b receives a\'s ask with `from` = a (off the wire), answers, and a receives the answer', async () => {
    const { a, b } = pair();
    const seenByB = []; b.subscribeToAsks((ask) => seenByB.push(ask));
    const answersAtA = []; a.subscribeToAnswers((ans) => answersAtA.push(ans));

    const built = createAsk({ text: 'anyone have a ladder?', tags: ['tools'], from: 'a', now });
    const r = await a.askChannel.broadcast(built.ask);
    expect(r).toMatchObject({ sent: 1, failed: 0, peers: 1 });
    expect(seenByB).toHaveLength(1);
    expect(seenByB[0]).toMatchObject({ id: built.ask.id, text: 'anyone have a ladder?', from: 'a' });

    const answer = answerAsk({ ask: seenByB[0], text: 'I do — come by', from: 'b', now }).answer;
    expect((await b.askChannel.sendAnswer(answer, seenByB[0].from)).ok).toBe(true);
    expect(answersAtA).toHaveLength(1);
    expect(answersAtA[0]).toMatchObject({ askId: built.ask.id, text: 'I do — come by', from: 'b' });
  });

  it('a forged `from` in the payload is ignored — the wire wins', async () => {
    const { a, b } = pair();
    const seen = []; b.subscribeToAsks((ask) => seen.push(ask));
    const built = createAsk({ text: 'hi', from: 'someone-else', now });
    await a.askChannel.broadcast({ ...built.ask, from: 'victim' });
    expect(seen[0].from).toBe('a');
  });
});

describe('cards, chat, invites ride the same binding', () => {
  it('a card, a chat line and an invite each reach their subscribers, validated', async () => {
    const { a, b } = pair();
    const cards = []; b.subscribeToCards((c) => cards.push(c));
    const chat = [];  b.subscribeToChat((m) => chat.push(m));
    const invites = []; b.subscribeToInvites((i) => invites.push(i));

    const card = createCard({ label: 'Anna', line: 'has a ladder', tags: ['tools'], from: 'a', now }).card;
    await a.askChannel.broadcastKind('nearby-card', { card });
    const msg = createChatMessage({ text: 'hello room', from: 'a', allows: roomAllows({ chat: true }), now }).message;
    await a.askChannel.broadcastKind('nearby-chat', { message: msg });
    const inv = prepareBroadcastInvite({
      uri: INVITE_URI, circleId: 'c1', circleName: 'Buren',
      expiresAt: T0 + 60_000, allows: { c1: true }, from: 'a', now,
    });
    expect(inv.ok, JSON.stringify(inv)).toBe(true);
    await a.askChannel.broadcastKind('nearby-invite', { invite: inv.invite });

    expect(cards).toHaveLength(1);   expect(cards[0]).toMatchObject({ label: 'Anna', from: 'a' });
    expect(chat).toHaveLength(1);    expect(chat[0]).toMatchObject({ text: 'hello room', from: 'a' });
    expect(invites).toHaveLength(1); expect(invites[0]).toMatchObject({ circleId: 'c1', from: 'a' });
  });

  it('an over-long card is refused on the way in — handled, dropped, no subscriber called', async () => {
    const { a, b } = pair();
    const cards = []; b.subscribeToCards((c) => cards.push(c));
    const handled = b.onPeerMessage('a', { subtype: 'nearby-card', card: { id: 'x', label: 'L'.repeat(5000), line: '', tags: [] } });
    expect(handled).toBe(true);
    expect(cards).toHaveLength(0);
  });
});

describe('who may speak — the room is who the surface lists', () => {
  it('a room payload from a key the surface does not list is dropped (handled, never delivered)', async () => {
    const seen = [];
    const refused = [];
    const b = createNearbyRoomBinding({
      sendPeerMessage: async () => {}, listPeers: () => [{ pubKey: 'a' }], now,
      onError: (err, phase) => refused.push(phase),
    });
    b.subscribeToAsks((ask) => seen.push(ask));
    const ask = createAsk({ text: 'from afar', from: 'z', now }).ask;
    expect(b.onPeerMessage('z', { subtype: 'nearby-ask', ask })).toBe(true);     // ours, refused
    expect(b.handlers['nearby-ask']('z', { subtype: 'nearby-ask', ask })).toBeUndefined();
    expect(seen).toHaveLength(0);
    expect(refused).toEqual(['refuse:nearby-ask', 'refuse:nearby-ask']);
    b.onPeerMessage('a', { subtype: 'nearby-ask', ask });                           // listed → delivered
    expect(seen).toHaveLength(1);
  });
});

describe('an ask that arrives while nobody is listening', () => {
  it('is held (while live) and handed to the next subscriber — the screen was closed, the room was not', async () => {
    const { a, b } = pair();
    const ask = createAsk({ text: 'anyone?', from: 'a', now }).ask;
    await a.askChannel.broadcast(ask);                     // b has no subscriber yet
    expect(b.heldAsks().map((x) => x.id)).toEqual([ask.id]);
    const seen = [];
    b.subscribeToAsks((x) => seen.push(x));                // the screen opens
    expect(seen.map((x) => x.id)).toEqual([ask.id]);
  });

  it('an ask this device ANSWERED is not replayed either', async () => {
    const { a, b } = pair();
    const ask = createAsk({ text: 'anyone?', from: 'a', now }).ask;
    await a.askChannel.broadcast(ask);
    const answer = answerAsk({ ask, text: 'me', from: 'b', now }).answer;
    expect((await b.askChannel.sendAnswer(answer, 'a')).ok).toBe(true);
    expect(b.heldAsks()).toHaveLength(0);
  });

  it('an expired ask is not replayed', async () => {
    let t = T0;
    const nodes = {};
    const make = (addr, other) => createNearbyRoomBinding({
      sendPeerMessage: async (to, payload) => { nodes[to]?.onPeerMessage(addr, payload); },
      listPeers: () => [{ pubKey: other }], myAddress: () => addr, now: () => t,
    });
    nodes.a = make('a', 'b'); nodes.b = make('b', 'a');
    await nodes.a.askChannel.broadcast(createAsk({ text: 'soon gone', from: 'a', now: () => t, ttlMs: 60_000 }).ask);
    t += 61_000;
    const seen = [];
    nodes.b.subscribeToAsks((x) => seen.push(x));
    expect(seen).toHaveLength(0);
    expect(nodes.b.heldAsks()).toHaveLength(0);
  });
});

describe('the router', () => {
  it('claims exactly the room\'s subtypes and leaves the rest to other handlers', () => {
    const { b } = pair();
    expect(Object.keys(b.handlers).sort()).toEqual([...NEARBY_ROOM_SUBTYPES].sort());
    expect(b.onPeerMessage('a', { subtype: 'not-a-subtype-this-router-knows' })).toBe(false);
    expect(b.onPeerMessage('a', null)).toBe(false);
  });

  it('a throwing subscriber does not stop its siblings', async () => {
    const { a, b } = pair();
    const good = vi.fn();
    b.subscribeToAsks(() => { throw new Error('bad render'); });
    b.subscribeToAsks(good);
    await a.askChannel.broadcast(createAsk({ text: 'x', from: 'a', now }).ask);
    expect(good).toHaveBeenCalledTimes(1);
  });

  it('unsubscribe stops delivery; close() drops everyone', async () => {
    const { a, b } = pair();
    const fn = vi.fn();
    const off = b.subscribeToAsks(fn);
    await a.askChannel.broadcast(createAsk({ text: 'one', from: 'a', now }).ask);
    off();
    await a.askChannel.broadcast(createAsk({ text: 'two', from: 'a', now }).ask);
    expect(fn).toHaveBeenCalledTimes(1);
    b.subscribeToAsks(fn);                                 // re-opening replays the live asks (one, two)
    expect(fn).toHaveBeenCalledTimes(3);
    b.close();
    await a.askChannel.broadcast(createAsk({ text: 'three', from: 'a', now }).ask);
    expect(fn).toHaveBeenCalledTimes(3);
    expect(b.heldAsks()).toHaveLength(1);                 // held for whoever opens the room next
  });
});

describe('through the controller — the screen actually asks the room', () => {
  it('askRoom reports the real reach and the other device\'s screen lists the ask', async () => {
    const { a, b } = pair();
    // A is SEEN by the room (a level chosen, a control that announces): a hidden person's question is refused by the
    // controller itself (nearbyHiddenSays.test.js)
    let report = null;
    const control = { set: (state) => { report = { requested: state, effective: state, degraded: false, perTransport: [] }; return report; }, report: () => report, subscribe: () => () => {} };
    const screenA = createNearbyScreen({ ...a.screenDeps(), control, levelChosen: () => true, t: (k) => k, now });
    const screenB = createNearbyScreen({ ...b.screenDeps(), t: (k) => k, now });
    screenA.open(); screenB.open();
    const r = await screenA.askRoom({ text: 'anyone have a ladder?' });
    expect(r).toMatchObject({ ok: true, sent: 1, peers: 1 });
    await tick();
    const asksAtB = screenB.model().asks;
    expect(asksAtB).toHaveLength(1);
    expect(asksAtB[0].ask).toMatchObject({ text: 'anyone have a ladder?', from: 'a' });
    screenA.close(); screenB.close();
  });
});

describe('the room outlives the screen, and re-tells itself to a newcomer', () => {
  /** Two bindings with a shared, mutable room list and a peer feed each side can be told about. */
  function roomOf() {
    const nodes = {}; const feeds = {};
    const peers = { a: [], b: [] };
    const make = (addr, face) => createNearbyRoomBinding({
      sendPeerMessage: async (to, payload) => { nodes[to]?.onPeerMessage(addr, JSON.parse(JSON.stringify(payload))); return { delivered: true }; },
      listPeers: () => peers[addr],
      subscribeToPeers: (fn) => { feeds[addr] = fn; return () => { feeds[addr] = null; }; },
      myAddress: () => addr, myFace: () => face, now,
    });
    nodes.a = make('a', { label: 'Anna' });
    nodes.b = make('b', { label: 'Bram' });
    const arrive = async (who, other) => { peers[who] = [{ pubKey: other }]; feeds[who]?.(peers[who]); await nodes[who].settled(); };
    return { ...nodes, arrive, peers };
  }

  it('a card shown while the screen was away is there when it comes back; chat is live-only (L65)', async () => {
    const { a, b, arrive } = roomOf();
    await arrive('a', 'b'); await arrive('b', 'a');
    await a.askChannel.broadcastKind('nearby-card', { card: createCard({ label: 'Anna', line: 'ladder', from: 'a', now }).card });
    await a.askChannel.broadcastKind('nearby-chat', { message: createChatMessage({ text: 'hi room', from: 'a', allows: roomAllows({ chat: true }), now }).message });
    const cards = []; const chat = [];
    b.subscribeToCards((c) => cards.push(c));   // the screen opens AFTER both arrived
    b.subscribeToChat((m) => chat.push(m));
    expect(cards.map((c) => c.label)).toEqual(['Anna']);
    expect(chat).toHaveLength(0);               // "don't record anything, they just miss out" — Frits
  });

  it('a newcomer is told my live ask, my card and my face — not the chat', async () => {
    const { a, b, arrive } = roomOf();
    // a is alone in the room and says things into it; b is not there yet.
    await a.askChannel.broadcast(createAsk({ text: 'ladder?', from: 'a', now }).ask);
    await a.askChannel.broadcastKind('nearby-card', { card: createCard({ label: 'Anna', line: 'x', from: 'a', now }).card });
    await a.askChannel.broadcastKind('nearby-chat', { message: createChatMessage({ text: 'old line', from: 'a', allows: roomAllows({ chat: true }), now }).message });
    // Nothing reached b (b was nowhere). Then b walks in: the handshake lists each on the other's side,
    // and a greets the newcomer.
    const asks = []; const cards = []; const chat = []; const faces = [];
    b.subscribeToAsks((x) => asks.push(x)); b.subscribeToCards((x) => cards.push(x));
    b.subscribeToChat((x) => chat.push(x)); b.subscribeToPresence((x) => faces.push(x));
    await arrive('b', 'a');
    await arrive('a', 'b');
    expect(asks.map((x) => x.text)).toEqual(['ladder?']);
    expect(cards.map((x) => x.label)).toEqual(['Anna']);
    expect(faces.map((x) => x.label)).toEqual(['Anna']);
    expect(chat).toHaveLength(0);
    expect(b.presenceOf('a')?.label).toBe('Anna');
  });

  it('a peer who leaves takes their card and face with them; an empty room forgets the chat', async () => {
    const { a, b, arrive, peers } = roomOf();
    await arrive('a', 'b'); await arrive('b', 'a');
    await a.askChannel.broadcastKind('nearby-card', { card: createCard({ label: 'Anna', line: 'x', from: 'a', now }).card });
    await a.askChannel.broadcastKind('nearby-chat', { message: createChatMessage({ text: 'hi', from: 'a', allows: roomAllows({ chat: true }), now }).message });
    expect(b.heldCards()).toHaveLength(1);
    peers.b = [];                                               // a left b's room
    expect(b.heldCards()).toHaveLength(0);
  });

  it('every room payload goes out AS the room key; with no room key nothing goes out at all', async () => {
    const sent = [];
    let room = 'room-key-1';
    const b = createNearbyRoomBinding({
      sendPeerMessage: async (to, payload, opts) => { sent.push({ to, opts }); return { delivered: true }; },
      listPeers: () => [{ pubKey: 'x' }], myAddress: () => room, now,
    });
    await b.askChannel.broadcast(createAsk({ text: 'q', from: 'me', now }).ask);
    expect(sent).toEqual([{ to: 'x', opts: { sendAs: 'room-key-1', requireSendAs: true, guarantee: 'now' } }]);
    room = null;   // out of the room
    const r = await b.askChannel.broadcast(createAsk({ text: 'q2', from: 'me', now }).ask);
    expect(sent.length, 'nothing sent without a room key (never as the agent\'s own key)').toBe(1);
    expect(r).toMatchObject({ sent: 0, failed: 1 });
  });

  it('reach counts what the transport handed over, not what was attempted', async () => {
    let n = 0;
    const b = createNearbyRoomBinding({
      sendPeerMessage: async () => ({ delivered: (n++ % 2) === 0 }),
      listPeers: () => [{ pubKey: 'x' }, { pubKey: 'y' }, { pubKey: 'z' }], myAddress: () => 'room-me', now,
    });
    const r = await b.askChannel.broadcast(createAsk({ text: 'q', from: 'me', now }).ask);
    expect(r).toMatchObject({ sent: 3, failed: 0, reached: 2, peers: 3 });
  });
});

describe('heard, not sent — the room rides the app\'s delivery receipts', () => {
  it('a room payload carries its msgId, the receiver confirms through the shell\'s receipt sender, the sender counts', async () => {
    const wire = [];
    const receipts = [];
    const map = new Map();
    const deliveryMap = { get: (k) => (map.has(k) ? map.get(k) : null), set: (k, v) => map.set(k, v) };
    const nodes = {};
    const make = (addr, other) => createNearbyRoomBinding({
      sendPeerMessage: async (to, payload) => { wire.push({ from: addr, to, payload }); nodes[to]?.onPeerMessage(addr, payload); return { delivered: true }; },
      listPeers: () => [{ pubKey: other }], myAddress: () => addr, now, deliveryMap: addr === 'a' ? deliveryMap : null,
    });
    nodes.a = make('a', 'b'); nodes.b = make('b', 'a');
    nodes.b.setLandedHook(async (info) => { receipts.push(info); });
    const heardAtA = []; nodes.a.subscribeToHeard((h) => heardAtA.push(h));

    const ask = createAsk({ text: 'ladder?', from: 'a', now }).ask;
    await nodes.a.askChannel.broadcast(ask);
    expect(wire[0].payload.msgId).toBe(ask.id);                       // stamped with the object's own id
    expect(map.get(ask.id)).toBe('maybe-received');                   // the shell's map knows the send
    expect(receipts).toEqual([{ msgId: ask.id, fromPeerAddr: 'a', source: 'receiver', via: expect.any(Function) }]);   // b's shell would now send the receipt

    // …and when that receipt reaches a's shell, its handler feeds the binding:
    expect(nodes.a.onReceipt('b', { subtype: 'delivery-receipt', messageId: ask.id })).toBe(true);
    expect(nodes.a.heardBy(ask.id)).toBe(1);
    // the first: my ask is out and its row shows at once, heard by nobody yet (nearbyMyAskKeptAtOnce.test.js)
    expect(heardAtA).toEqual([{ msgId: ask.id, heard: 0 }, { msgId: ask.id, heard: 1 }]);
    nodes.a.onReceipt('b', { subtype: 'delivery-receipt', messageId: ask.id });   // a repeat is not a second peer
    expect(nodes.a.heardBy(ask.id)).toBe(1);
    expect(nodes.a.onReceipt('b', { subtype: 'delivery-receipt', messageId: 'not-ours' })).toBe(false);
  });

  it('a refused payload is not confirmed', async () => {
    const receipts = [];
    const b = createNearbyRoomBinding({ sendPeerMessage: async () => {}, listPeers: () => [{ pubKey: 'a' }], now });
    b.setLandedHook(async (info) => { receipts.push(info); });
    b.onPeerMessage('a', { subtype: 'nearby-card', msgId: 'c1', card: { id: 'c1', label: 'L'.repeat(5000), line: '', tags: [] } });
    b.onPeerMessage('z', { subtype: 'nearby-ask', msgId: 'x', ask: createAsk({ text: 'hi', from: 'z', now }).ask });
    expect(receipts).toEqual([]);
  });

  // The receipt goes to a stranger in the room, so it speaks as the room key like every other room send: composed the
  // way the web shell composes it (circleApp.js: the person's receipt sender over the agent's sendPeerMessage, handed to
  // setLandedHook), a receipt that left unscoped would sign as the person's own identity and hand over their address.
  it('the receipt to a room peer speaks as the room key, never as the person', async () => {
    const wire = [];
    let roomKey = 'room-b';
    const agentSend = async (to, payload, opts = {}) => { wire.push({ to, subtype: payload?.subtype, opts }); return { delivered: true }; };
    const b = createNearbyRoomBinding({ sendPeerMessage: agentSend, listPeers: () => [{ pubKey: 'room-a' }], myAddress: () => roomKey, now });
    b.setLandedHook(makeReceiptSender({ getSettings: () => ({ sendReceipts: true }), sendTo: agentSend }));
    b.onPeerMessage('room-a', { subtype: 'nearby-ask', msgId: 'q1', ask: createAsk({ text: 'ladder?', from: 'room-a', now }).ask });
    await vi.waitFor(() => expect(wire.filter((w) => w.subtype === 'delivery-receipt')).toHaveLength(1));
    expect(wire.find((w) => w.subtype === 'delivery-receipt'))
      .toEqual({ to: 'room-a', subtype: 'delivery-receipt', opts: { sendAs: 'room-b', requireSendAs: true, guarantee: 'now' } });

    // out of the room (the key already gone): no receipt at all, not one in the person's own name
    roomKey = null;
    b.onPeerMessage('room-a', { subtype: 'nearby-ask', msgId: 'q2', ask: createAsk({ text: 'still?', from: 'room-a', now }).ask });
    await new Promise((r) => setTimeout(r, 10));
    expect(wire.filter((w) => w.subtype === 'delivery-receipt')).toHaveLength(1);
  });
});

describe('the invite door — announcing a circle invite into the room', () => {
  it('announces to whoever is listed, tells newcomers, and reports the real reach', async () => {
    const { a, b } = pair();
    const invites = []; b.subscribeToInvites((i) => invites.push(i));
    const res = await a.announceInvite({ uri: INVITE_URI, circleId: 'c1', circleName: 'Buren', expiresAt: T0 + 60_000 });
    expect(res).toMatchObject({ ok: true, sent: 1, peers: 1 });
    expect(invites).toHaveLength(1);
    expect(invites[0]).toMatchObject({ circleId: 'c1', circleName: 'Buren', from: 'a' });
  });

  it('an empty room is said, not hidden', async () => {
    const a = createNearbyRoomBinding({ sendPeerMessage: async () => {}, listPeers: () => [], now });
    expect(await a.announceInvite({ uri: INVITE_URI, circleId: 'c1' })).toMatchObject({ ok: false, reason: 'nobody-nearby', peers: 0 });
  });

  // A phone that has not entered the room (Nearby never opened since the app started) sees the others listed but has no
  // room key: every send was refused one by one and the screen said "Announced to 0 of 2 nearby", with no reason (a
  // two-phone walk, 2026-12-07). It is said, and nothing is sent; the room is entered by opening Nearby, where the
  // person chooses who they are there, never behind their back from the invite screen.
  it('not in the room: said as such, and nothing goes out', async () => {
    const sendPeerMessage = vi.fn(async () => {});
    const a = createNearbyRoomBinding({ sendPeerMessage, listPeers: () => [{ pubKey: 'b' }, { pubKey: 'c' }], myAddress: () => null, now });
    expect(await a.announceInvite({ uri: INVITE_URI, circleId: 'c1' })).toMatchObject({ ok: false, reason: 'not-in-room', peers: 2 });
    expect(sendPeerMessage).not.toHaveBeenCalled();
  });

  // The agent's room send ('now', never held) resolves with NOTHING when it went out and throws when it did not. Read as
  // "not confirmed", a delivered invite counted 0: the Fairphone said "Announced to 0 of 3 nearby" while the Samsung had
  // the invite in 91 ms (a two-phone probe, 2026-12-08).
  it('a room send that resolved went out: it counts as reached', async () => {
    const sendPeerMessage = vi.fn(async (to) => { if (to === 'c') throw new Error('address-not-held'); return undefined; });
    const a = createNearbyRoomBinding({ sendPeerMessage, listPeers: () => [{ pubKey: 'b' }, { pubKey: 'c' }], myAddress: () => 'room-a', now });
    const res = await a.announceInvite({ uri: INVITE_URI, circleId: 'c1', expiresAt: T0 + 60_000 });
    expect(res).toMatchObject({ ok: true, reached: 1, peers: 2, failed: 1 });
  });

  it('every answer has its own words, decided once for both shells', () => {
    const t = (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k);
    expect(announceInviteText({ ok: true, reached: 1, peers: 2 }, t)).toBe('circle.invite.announce_nearby_done:{"reached":1,"peers":2}');
    expect(announceInviteText({ ok: true }, t)).toBe('circle.invite.announce_nearby_done:{"reached":0,"peers":0}');
    expect(announceInviteText({ ok: false, reason: 'not-in-room', peers: 2 }, t)).toBe('circle.invite.announce_nearby_not_in_room');
    expect(announceInviteText({ ok: false, reason: 'nobody-nearby' }, t)).toBe('circle.invite.announce_nearby_nobody');
    expect(announceInviteText({ ok: false, reason: 'broadcast-failed' }, t)).toBe('circle.invite.announce_nearby_failed');
    expect(announceInviteText(null, t)).toBe(null);
  });
});

describe('rung 4 — the deliberate reach exchange', () => {
  // a signature is the card's key over the room key and the card (`reachCardMessage`); here a stand-in that says so
  const signer = (key) => (roomKey) => ({ card: cardOf(key), sig: fakeSig(key, reachCardMessage(roomKey, cardOf(key))) });
  function reachPair() {
    const nodes = {}; const books = { a: [], b: [] };
    const make = (addr, other, selfKey) => createNearbyRoomBinding({
      sendPeerMessage: async (to, payload) => { nodes[to]?.onPeerMessage(addr, JSON.parse(JSON.stringify(payload))); return { delivered: true }; },
      listPeers: () => [{ pubKey: other }], myAddress: () => addr, now, verify,
      myReachCard: signer(selfKey), takeCard: async (card) => { books[addr].push(card); return { ok: true }; },
    });
    // 'a' and 'b' are ROOM keys; the cards name each person's own key (A_SELF, B_SELF)
    nodes.a = make('a', 'b', A_SELF);
    nodes.b = make('b', 'a', B_SELF);
    return { ...nodes, books };
  }

  it('one tap shares my card and asks back; the other side takes it into the book and can answer with theirs', async () => {
    const { a, b, books } = reachPair();
    const atB = []; b.subscribeToReach((r) => atB.push(r));
    const atA = []; a.subscribeToReach((r) => atA.push(r));
    const r = await a.shareReach('b', { press: { trigger: 'chip', event: {} } });
    expect(r.ok).toBe(true);
    await b.settled();
    expect(books.b, 'the card went through the one add, before anyone was told').toEqual([cardOf(A_SELF)]);
    expect(atB).toHaveLength(1);
    // the card names a's OWN address: that is the contact, never the room key 'a' it came from
    expect(atB[0]).toMatchObject({ from: 'a', contactId: A_SELF, address: A_SELF, name: 'Naam', wantBack: true, card: cardOf(A_SELF) });
    expect(b.pendingReachFrom(A_SELF), 'the contact thread asks by the address').toBeTruthy();
    // 'share back' from the contact's thread (keyed by the address) goes to the room key the card came from
    const back = await b.shareReach(A_SELF, { wantBack: false, press: { trigger: 'reach-back-yes', event: {} } });
    expect(back.ok).toBe(true);
    await a.settled();
    expect(b.pendingReachFrom(A_SELF)).toBeNull();          // answering settles the ask
    expect(atA[0]).toMatchObject({ from: 'b', address: B_SELF, wantBack: false });
    expect(books.a).toEqual([cardOf(B_SELF)]);
  });

  it('a share happens only from a press on the chip; every attempt is logged with its trigger', async () => {
    // 2026-10-30, two phones: "how to reach me" left the Samsung twice with nobody pressing Share. Whatever the cause,
    // the share is the disclosure, so it takes the press it came from — never a call derived from anything else.
    const sent = []; const logged = [];
    const a = createNearbyRoomBinding({
      sendPeerMessage: async (to, payload) => { sent.push(payload); return { delivered: true }; },
      listPeers: () => [{ pubKey: 'b' }], myAddress: () => 'a', now,
      myReachCard: signer(A_SELF), onShare: (rec) => logged.push(rec),
    });
    expect(await a.shareReach('b')).toMatchObject({ ok: false, reason: 'no-press' });
    expect(await a.shareReach('b', { press: { trigger: 'somewhere' , event: {} } })).toMatchObject({ ok: false, reason: 'no-press' });
    expect(await a.shareReach('b', { press: { trigger: 'chip', event: { isTrusted: false } } })).toMatchObject({ ok: false, reason: 'no-press' });
    expect(sent, 'nothing left without a press').toEqual([]);
    expect((await a.shareReach('b', { press: { trigger: 'chip', event: {} } })).ok).toBe(true);
    expect(sent).toHaveLength(1);
    expect(Object.keys(sent[0].reach).sort(), 'the card, its signature, the ask-back: nothing beside them').toEqual(['card', 'sig', 'wantBack']);
    expect(logged.map((r) => [r.kind, r.trigger, r.ok])).toEqual([
      ['reach-share', 'none', false], ['reach-share', 'none', false], ['reach-share', 'none', false], ['reach-share', 'chip', true],
    ]);
  });

  it('the answer still lands after the sender left the room (the rung is not proximity-gated)', async () => {
    const b = createNearbyRoomBinding({ sendPeerMessage: async () => {}, listPeers: () => [], now, verify, takeCard: async () => ({ ok: true }) });
    const seen = []; b.subscribeToReach((r) => seen.push(r));
    expect(b.onPeerMessage('a', { subtype: 'nearby-reach', reach: { ...signer(A_SELF)('a'), wantBack: false } })).toBe(true);
    await b.settled();
    expect(seen).toHaveLength(1);
    expect(b.pendingReachFrom('a')).toBeNull();               // a gift needs no settling — no ask-back bar
  });

  it('each refusal is named, and a refused or unkept card opens nothing', async () => {
    const good = { subtype: 'nearby-reach', reach: { ...signer(A_SELF)('a'), wantBack: true } };
    expect(readReach(good, 'a', { verify }).ok, 'the control').toBe(true);
    expect(readReach({ subtype: 'nearby-chat' }, 'a', { verify })).toEqual({ ok: false, reason: 'not-a-reach' });
    expect(readReach({ subtype: 'nearby-reach', reach: { address: A_SELF, transports: { relay: { url: 'wss://x' } } } }, 'a', { verify }), 'the old shape').toEqual({ ok: false, reason: 'no-card' });
    expect(readReach({ subtype: 'nearby-reach', reach: { card: 'onderling-contact://AAAA', sig: 'x' } }, 'a', { verify })).toEqual({ ok: false, reason: 'malformed-card' });
    expect(readReach({ subtype: 'nearby-reach', reach: { card: good.reach.card } }, 'a', { verify })).toEqual({ ok: false, reason: 'no-signature' });
    // the same card and signature from ANOTHER room key: someone handing out a card that is not theirs
    expect(readReach(good, 'm', { verify })).toEqual({ ok: false, reason: 'card-not-its-senders' });

    const errors = []; const book = [];
    const b = createNearbyRoomBinding({ sendPeerMessage: async () => {}, listPeers: () => [{ pubKey: 'a' }], now, verify,
      takeCard: async (card) => { book.push(card); return { ok: false, reason: 'malformed-card' }; }, onError: (err, phase) => errors.push(`${phase}: ${err.message}`) });
    const seen = []; b.subscribeToReach((r) => seen.push(r));
    expect(b.onPeerMessage('m', good)).toBe(true);
    await b.settled();
    expect(book, 'a card that is not its sender\'s never reaches the book').toEqual([]);
    expect(b.onPeerMessage('a', good)).toBe(true);
    await b.settled();
    expect(book).toHaveLength(1);
    expect(seen, 'a card the book did not keep opens no thread').toEqual([]);
    expect(b.pendingReachFrom('a')).toBeNull();
    expect(errors).toEqual(['receive:reach: a shared card was refused: card-not-its-senders', 'receive:reach: a shared card was not kept: malformed-card']);
    // without a book to take it, no card is taken
    const none = createNearbyRoomBinding({ sendPeerMessage: async () => {}, listPeers: () => [{ pubKey: 'a' }], now, verify });
    const seenNone = []; none.subscribeToReach((r) => seenNone.push(r));
    none.onPeerMessage('a', good); await none.settled();
    expect(seenNone).toEqual([]);
  });

  it('sharing with nothing to share, or outside the room, says so', async () => {
    const mk = (o) => createNearbyRoomBinding({ sendPeerMessage: async () => {}, listPeers: () => [{ pubKey: 'x' }], now, onShare: () => {}, ...o });
    expect(await mk({ myAddress: () => 'a' }).shareReach('x', { press: { trigger: 'chip', event: {} } })).toMatchObject({ ok: false, reason: 'nothing-to-share' });
    expect(await mk({ myAddress: () => 'a', myReachCard: async () => null }).shareReach('x', { press: { trigger: 'chip', event: {} } })).toEqual({ ok: false, reason: 'nothing-to-share' });
    expect(await mk({ myReachCard: signer(A_SELF) }).shareReach('x', { press: { trigger: 'chip', event: {} } })).toMatchObject({ ok: false, reason: 'not-in-room' });
  });

  it('the door hears whether I shared my card with that room key first; a card it holds opens nothing; the share names whom', async () => {
    // Frits 2026-12-04: the card goes to the contact door (nearbyIdentity → contactThreadChannel.cardAtDoor). The binding's part
    // is what only the room knows: that I shared my card with this room key in this visit ("I wrote to them first").
    const asked = []; const opened = [];
    const b = createNearbyRoomBinding({
      sendPeerMessage: async () => ({ delivered: true }), listPeers: () => [{ pubKey: 'a' }, { pubKey: 'c' }], myAddress: () => 'b', now, verify,
      myReachCard: signer(B_SELF), onShare: () => {}, onError: () => {},
      takeCard: async (card, m) => { asked.push(m); return m.chosen ? { ok: true } : { ok: false, reason: 'held' }; },
    });
    b.subscribeToReach((r) => opened.push(r.from));
    // nobody asked: the door holds it, and nothing opens
    b.onPeerMessage('a', { subtype: 'nearby-reach', reach: { ...signer(A_SELF)('a'), wantBack: true } });
    await b.settled();
    expect(asked[0]).toEqual({ contactId: A_SELF, address: A_SELF, chosen: false });
    expect(opened).toEqual([]);
    expect(b.pendingReachFrom('a'), 'a held card asks nothing back here: the request does').toBeNull();
    // I share with 'c' (they have a face in the room): the notice names them, and their card back is chosen
    b.onPeerMessage('c', { subtype: 'nearby-presence', presence: { label: 'Ans' } });
    const r = await b.shareReach('c', { press: { trigger: 'chip', event: {} } });
    expect(reachShareNotice(r), 'the person is told whom their card went to').toEqual({ key: 'reach_shared_with', vars: { name: 'Ans' } });
    const C_SELF = 'C-self-key-0000000000000000000000000000000000';
    b.onPeerMessage('c', { subtype: 'nearby-reach', reach: { ...signer(C_SELF)('c'), wantBack: false } });
    await b.settled();
    expect(asked[1]).toEqual({ contactId: C_SELF, address: C_SELF, chosen: true });
    expect(opened).toEqual(['c']);
    expect(reachShareNotice({ ok: true }), 'no name in the room: the plain line').toEqual({ key: 'reach_shared_you' });
    expect(reachShareNotice({ ok: false })).toEqual({ key: 'reach_not_shared_failed' });
  });

  it('a card the door held waits ON THE ROOM SCREEN: Accept (a press) takes it through the request\'s own accept, then the share-back prompt', async () => {
    // Frits 2026-12-04 (B): the card waits on the room screen until a tap. The hold is the message request; the room
    // only remembers which room key it came from, and Accept is the request's own accept, not a second one.
    const accepted = []; const opened = []; let held = 0;
    const b = createNearbyRoomBinding({
      sendPeerMessage: async () => ({ delivered: true }), listPeers: () => [{ pubKey: 'a' }], myAddress: () => 'b', now, verify,
      myReachCard: signer(B_SELF), onShare: () => {}, onError: () => {},
      takeCard: async () => ({ ok: false, reason: 'held' }),
      acceptCard: async (contactId) => { accepted.push(contactId); return { accepted: true }; },
    });
    b.subscribeToReach((r) => opened.push(r.from));
    b.subscribeToCardsAtDoor(() => { held += 1; });
    b.onPeerMessage('a', { subtype: 'nearby-reach', reach: { ...signer(A_SELF)('a'), wantBack: true } });
    await b.settled();
    expect(b.cardsAtDoor()).toEqual([expect.objectContaining({ from: 'a', name: 'Naam', contactId: A_SELF })]);
    expect(held, 'the room screen is told').toBeGreaterThan(0);
    expect(opened).toEqual([]);
    // no press, no accept
    expect(await b.acceptCardAtDoor('a')).toMatchObject({ ok: false, reason: 'no-press' });
    expect(await b.acceptCardAtDoor('a', { press: { trigger: 'held-accept', event: { isTrusted: false } } })).toMatchObject({ ok: false, reason: 'no-press' });
    expect(accepted).toEqual([]);
    const r = await b.acceptCardAtDoor('a', { press: { trigger: 'held-accept', event: {} } });
    expect(r).toMatchObject({ ok: true, name: 'Naam' });
    expect(accepted, 'the request\'s accept, by the identity the card names').toEqual([A_SELF]);
    expect(opened, 'the thread opens as for any card taken').toEqual(['a']);
    expect(b.pendingReachFrom(A_SELF), 'it asked for mine back: the share-back prompt').toBeTruthy();
    expect(b.cardsAtDoor()).toEqual([]);
    expect(await b.acceptCardAtDoor('a', { press: { trigger: 'held-accept', event: {} } })).toMatchObject({ ok: false, reason: 'nothing-held' });
  });

  it('a held card that the request\'s accept refuses stays on the screen, and says why', async () => {
    const b = createNearbyRoomBinding({
      sendPeerMessage: async () => ({ delivered: true }), listPeers: () => [{ pubKey: 'a' }], myAddress: () => 'b', now, verify, onError: () => {},
      takeCard: async () => ({ ok: false, reason: 'held' }),
      acceptCard: async () => ({ accepted: false, reason: 'no-contacts' }),
    });
    b.onPeerMessage('a', { subtype: 'nearby-reach', reach: { ...signer(A_SELF)('a'), wantBack: false } });
    await b.settled();
    expect(await b.acceptCardAtDoor('a', { press: { trigger: 'held-accept', event: {} } })).toMatchObject({ ok: false, reason: 'no-contacts' });
    expect(b.cardsAtDoor()).toHaveLength(1);
  });

  it('a held card whose request is already gone (accepted, ignored or blocked in Contacten) leaves the screen, with no failure to tell', async () => {
    const b = createNearbyRoomBinding({
      sendPeerMessage: async () => ({ delivered: true }), listPeers: () => [{ pubKey: 'a' }], myAddress: () => 'b', now, verify, onError: () => {},
      takeCard: async () => ({ ok: false, reason: 'held' }),
      acceptCard: async () => ({ accepted: false, reason: 'no-such-request' }),
    });
    const seen = []; b.subscribeToCardsAtDoor((rows) => seen.push(rows.length));
    b.onPeerMessage('a', { subtype: 'nearby-reach', reach: { ...signer(A_SELF)('a'), wantBack: false } });
    await b.settled();
    expect(b.cardsAtDoor()).toHaveLength(1);
    expect(await b.acceptCardAtDoor('a', { press: { trigger: 'held-accept', event: {} } }), 'nothing failed: there is nothing left to accept')
      .toMatchObject({ ok: false, reason: 'no-such-request', gone: true });
    expect(b.cardsAtDoor(), 'the row whose Accept can only fail is gone').toEqual([]);
    expect(seen.at(-1), 'the screen is told').toBe(0);
  });
});

describe('an answer stays in the room (it opens no thread, makes no contact)', () => {
  it('an answer to my ask is held under my ask, with the answerer\'s face; an answer to an ask I did not put out is nobody\'s', async () => {
    const { a, b, arrive } = (() => {
      const nodes = {}; const feeds = {}; const peers = { a: [], b: [] };
      const make = (addr) => createNearbyRoomBinding({
        sendPeerMessage: async (to, payload) => { nodes[to]?.onPeerMessage(addr, JSON.parse(JSON.stringify(payload))); return { delivered: true }; },
        listPeers: () => peers[addr], subscribeToPeers: (fn) => { feeds[addr] = fn; return () => {}; },
        myAddress: () => addr, myFace: () => ({ label: addr === 'a' ? 'Anna' : 'Bram' }), now,
      });
      nodes.a = make('a'); nodes.b = make('b');
      return { ...nodes, arrive: async (who, other) => { peers[who] = [{ pubKey: other }]; feeds[who]?.(peers[who]); await nodes[who].settled(); } };
    })();
    await arrive('a', 'b'); await arrive('b', 'a');
    const { ask } = createAsk({ text: 'wie heeft een ladder?', from: 'a', now });
    await a.askChannel.broadcast(ask);
    await b.askChannel.sendAnswer({ askId: ask.id, text: 'ik', from: 'b', createdAt: now() }, 'a');
    const mine = a.myAsks();
    expect(mine[0].answers).toEqual([{ from: 'b', text: 'ik', receivedAt: expect.any(Number), label: 'Bram' }]);
    await b.askChannel.sendAnswer({ askId: 'not-mine', text: 'x', from: 'b', createdAt: now() }, 'a');
    expect(a.myAsks()[0].answers).toHaveLength(1);
  });
});

describe('my asks carry their heard counts (the ask row)', () => {
  it('myAsks() lists what I asked, and the count moves with the receipts', async () => {
    const { a } = pair();
    const ask = createAsk({ text: 'ladder?', from: 'a', now }).ask;
    await a.askChannel.broadcast(ask);
    expect(a.myAsks()).toMatchObject([{ ask: { id: ask.id }, heard: 0 }]);
    a.onReceipt('b', { subtype: 'delivery-receipt', messageId: ask.id });
    expect(a.myAsks()[0].heard).toBe(1);
  });
});

describe('the face picker (L63)', () => {
  it('announceFace tells everyone listed the current face, now', async () => {
    const sent = [];
    let label = 'Frits';
    const b = createNearbyRoomBinding({
      sendPeerMessage: async (to, payload) => { sent.push({ to, payload }); },
      listPeers: () => [{ pubKey: 'x' }, { pubKey: 'y' }], myAddress: () => 'room-me',
      myFace: () => (label ? { label } : null), now,
    });
    expect(await b.announceFace()).toEqual({ announced: 2, label: 'Frits' });
    expect(sent.map((s) => s.payload)).toMatchObject([
      { subtype: 'nearby-presence', presence: { label: 'Frits' } },
      { subtype: 'nearby-presence', presence: { label: 'Frits' } },
    ]);
    // "Nobody" — or a handle the profile does not have. Either way the room is holding a name that is
    // no longer yours, and staying silent leaves it there for as long as the peer is listed. A face
    // that resolves to nothing is a RETRACTION, and it has to travel.
    label = null;
    sent.length = 0;
    // The null label comes back too: "handle" with no handle set looks exactly like "Nobody" from the
    // outside, and the shell can only say so if the binding tells it what actually went out.
    expect(await b.announceFace()).toEqual({ announced: 2, label: null });
    expect(sent.map((s) => s.payload)).toMatchObject([
      { subtype: 'nearby-presence', presence: { label: null } },
      { subtype: 'nearby-presence', presence: { label: null } },
    ]);
  });

  it('the shells are told when a pick announced nothing — and NOT when "Nobody" was the pick', () => {
    // Both shells ask this one function rather than reading `result.label` themselves: the two of them
    // deciding it separately is exactly how a rule like this drifts into two rules.
    expect(faceNoticeFor({ choice: 'handle', result: { announced: 2, label: null } })).toEqual({ key: 'face_empty' });
    expect(faceNoticeFor({ choice: 'name',   result: { announced: 0, label: null } })).toEqual({ key: 'face_empty' });
    expect(faceNoticeFor({ choice: 'none',   result: { announced: 2, label: null } }),
      'choosing Nobody got exactly what it asked for').toBeNull();
    expect(faceNoticeFor({ choice: 'handle', result: { announced: 2, label: 'Ada' } })).toBeNull();
    expect(faceNoticeFor({ choice: 'handle', result: undefined }),
      'no room wired ⇒ nothing to report').toBeNull();
  });

  it('a retraction arriving from a peer CLEARS the label it had set', async () => {
    const b = createNearbyRoomBinding({
      sendPeerMessage: async () => {}, listPeers: () => [{ pubKey: 'peer-1' }], now,
    });
    b.onPeerMessage('peer-1', { subtype: 'nearby-presence', presence: { label: 'Ada' } });
    expect(b.presenceOf('peer-1')).toMatchObject({ label: 'Ada' });

    b.onPeerMessage('peer-1', { subtype: 'nearby-presence', presence: { label: null } });
    expect(b.presenceOf('peer-1'), 'the stored face is cleared, not left at its last value')
      .toMatchObject({ label: null });
  });
});

describe('what this device keeps of a room conversation (the keep port)', () => {
  it('room chat both ways, my ask, the answer to it, and the card link: each kept once, peers named by room key', async () => {
    const nodes = {}; const kept = { a: [], b: [] };
    const make = (addr, other, mine) => createNearbyRoomBinding({
      sendPeerMessage: async (to, payload) => { nodes[to]?.onPeerMessage(addr, JSON.parse(JSON.stringify(payload))); return { delivered: true }; },
      listPeers: () => [{ pubKey: other }], myAddress: () => addr, now,
      verify, takeCard: async () => ({ ok: true }),
      myReachCard: (roomKey) => ({ card: cardOf(mine), sig: fakeSig(mine, reachCardMessage(roomKey, cardOf(mine))) }),
      keep: { line: (x) => kept[addr].push({ line: x }), card: (x) => kept[addr].push({ card: x }) },
    });
    nodes.a = make('a', 'b', A_SELF);
    nodes.b = make('b', 'a', B_SELF);
    const { ask } = createAsk({ text: 'wie heeft een ladder?', from: 'a', now });
    await nodes.a.askChannel.broadcast(ask);
    await nodes.b.askChannel.sendAnswer({ askId: ask.id, text: 'ik', from: 'b', createdAt: now() }, 'a');
    await nodes.a.askChannel.broadcastKind('nearby-chat', { message: { id: 'm1', text: 'top', from: 'a', createdAt: now() } });
    await nodes.a.shareReach('b', { press: { trigger: 'chip', event: {} } });
    await nodes.b.settled();
    expect(kept.a).toEqual([
      { line: { peer: null, who: 'me', text: 'wie heeft een ladder?' } },
      { line: { peer: 'b', who: 'them', text: 'ik' } },
      { line: { peer: null, who: 'me', text: 'top' } },
    ]);
    expect(kept.b).toEqual([
      { line: { peer: 'a', who: 'them', text: 'wie heeft een ladder?' } },
      { line: { peer: 'a', who: 'me', text: 'ik' } },
      { line: { peer: 'a', who: 'them', text: 'top' } },
      { card: { peer: 'a', address: A_SELF } },
    ]);
  });
});

describe('what a card share says afterwards', () => {
  it('shared, or WHY not: a refused share is never silent, and every notice has its words in both languages', async () => {
    expect(reachShareNotice({ ok: true })).toEqual({ key: 'reach_shared_you' });
    // nothing to share: each cause its own true words (the lock sentence only for the closed lock)
    expect(reachShareNotice({ ok: false, reason: 'nothing-to-share', why: 'no-address' })).toEqual({ key: 'reach_not_shared_address' });
    expect(reachShareNotice({ ok: false, reason: 'nothing-to-share', why: 'no-self' })).toEqual({ key: 'reach_not_shared_self' });
    expect(reachShareNotice({ ok: false, reason: 'nothing-to-share', why: 'no-card' })).toEqual({ key: 'reach_not_shared_card' });
    expect(reachShareNotice({ ok: false, reason: 'nothing-to-share', why: 'cannot-sign' })).toEqual({ key: 'reach_not_shared_card' });
    expect(reachShareNotice({ ok: false, reason: 'nothing-to-share' }), 'no cause named: never the lock sentence').toEqual({ key: 'reach_not_shared_card' });
    expect(reachShareNotice({ ok: false, reason: 'not-in-room' })).toEqual({ key: 'reach_not_shared_room' });
    expect(reachShareNotice({ ok: false, reason: 'send-failed' })).toEqual({ key: 'reach_not_shared_failed' });
    expect(reachShareNotice({ ok: false, reason: 'the relay closed' }), 'any other failure is still said').toEqual({ key: 'reach_not_shared_failed' });
    // a call nobody pressed is not the person's act; no room at all (the binding is absent) says nothing either
    expect(reachShareNotice({ ok: false, reason: 'no-press' })).toBeNull();
    expect(reachShareNotice(undefined)).toBeNull();
    // the binding's own answers are the ones the notice knows
    const none = createNearbyRoomBinding({ sendPeerMessage: async () => {}, listPeers: () => [{ pubKey: 'x' }], now, myAddress: () => 'a', onShare: () => {} });
    expect(reachShareNotice(await none.shareReach('x', { press: { trigger: 'chip', event: {} } }))).toEqual({ key: 'reach_not_shared_card' });
    // ...and the cause the identity names travels through shareReach to the words
    for (const [why, key] of [['no-address', 'reach_not_shared_address'], ['no-self', 'reach_not_shared_self'], ['no-card', 'reach_not_shared_card'], ['cannot-sign', 'reach_not_shared_card']]) {
      const b = createNearbyRoomBinding({ sendPeerMessage: async () => {}, listPeers: () => [{ pubKey: 'x' }], now, myAddress: () => 'a', onShare: () => {}, myReachCard: async () => ({ reason: why }) });
      const r = await b.shareReach('x', { press: { trigger: 'chip', event: {} } });
      expect(r, why).toEqual({ ok: false, reason: 'nothing-to-share', why });
      expect(reachShareNotice(r), why).toEqual({ key });
    }
    for (const lang of ['en', 'nl']) {
      const words = (await import(`../../src/locales/circle.${lang}.json`)).default.nearbyScreen;
      for (const key of ['reach_shared_you', 'reach_not_shared_address', 'reach_not_shared_self', 'reach_not_shared_card', 'reach_not_shared_room', 'reach_not_shared_failed']) {
        expect(typeof words[key]?.text === 'string' && words[key].text.length > 10, `${lang}: ${key}`).toBe(true);
      }
    }
  });
});

describe('a leave crosses with its hidden mark', () => {
  it('a hidden leave arrives hidden; a closed view arrives as a plain leave', async () => {
    const { a, b } = pair();
    const seen = []; b.subscribeToPresence((p) => seen.push(p));
    await a.announceLeaving({ hidden: true });
    await a.announceLeaving();
    expect(seen.map((p) => [p.from, p.leaving, p.hidden ?? false])).toEqual([['a', true, true], ['a', true, false]]);
  });
});

describe('the screen can announce me again', () => {
  it('screenDeps().announceArriving sends a presence with no leave, which brings me back on the other list', async () => {
    const { a, b } = pair();
    const seen = []; b.subscribeToPresence((p) => seen.push(p));
    await a.screenDeps().announceArriving();
    expect(seen).toHaveLength(1);
    expect(seen[0].from).toBe('a');
    expect(seen[0].leaving).toBeUndefined();
  });
});
