/**
 * A CARD SHARED IN NEARBY MAKES SOMEONE YOU CAN WRITE TO. Two phones (2026-11-27 and again 2026-12-03, with a probe):
 * Fair shares her card in the Nearby room, Tess receives it, the contact thread opens and the contact row is there —
 * and Tess's first line to Fair is held as 'unknown-address', then refused: "this device does not know who that
 * address is. Add their card first". The send gate lets a person-key send through for a contact in the CONTACT BOOK
 * (pinboard `listContacts`, `keptContactOf`); the phone kept a Nearby card in its PEER GRAPH only, which the gate
 * never reads. A shared circle hid it: the address is then a roster member's.
 *
 * So what the room shares is the CONTACT CARD itself, signed by the card's own key over the room key it is shared
 * from, and the receiver takes it through the one add every card goes through. The real agents over a real relay; the
 * room is the binding both shells compose, each side's card made and taken by the shared identity (nearbyIdentity.js),
 * with the room's wire stood in for by a direct hand-over between the two bindings ('room-tess', 'room-fair').
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { VaultMemory } from '@onderling/vault';
import { createMemoryBackend } from '@onderling/pseudo-pod';
import { startJourneyRelay } from './support/testRelay.js';
import { AgentIdentity } from '@onderling/core';
import { createNearbyRoomBinding, readReach, reachCardMessage } from '../src/v2/nearbyRoomBinding.js';
import { createNearbyIdentity } from '../src/v2/nearbyIdentity.js';
import { acceptMessageRequest } from '../src/v2/messageRequestAccept.js';
import { decodeContactCard } from '../src/v2/contactCardLink.js';
import { bootRealAgentNode, connectNodesOverRelay, until, teardown } from './support/pairRealAgents.js';

const requestsOf = async (node) => (await node.agent.callSkill('pinboard', 'listMessageRequests', {}))?.requests ?? [];
const contactsOf = async (node) => (await node.agent.callSkill('pinboard', 'listContacts', {}))?.contacts ?? [];
const boot = (label) => bootRealAgentNode(label, { itemsLane: true, contactChannel: true, agentOpts: { ownerRootVault: new VaultMemory(), chatVault: new VaultMemory(), registryBackend: createMemoryBackend() } });
const PRESS = { trigger: 'chip', event: {} };
const PRESS_ACCEPT = { trigger: 'held-accept', event: {} };   // Accept on the room screen

describe('a Nearby card, then the first direct line to that contact', () => {
  let relay; let tess; let fair; const rooms = {}; const wire = []; const refused = [];

  // one side of the room, composed as a shell composes it: the shared identity over the real agent, the binding over it
  const roomOf = (node, roomKey, otherKey, roomSelf = { id: 'default' }) => {
    const identity = createNearbyIdentity({
      callSkill: (app, op, args) => node.agent.callSkill(app, op, args),
      roomSelf: () => roomSelf,   // the self this device entered the room as
      signAs: (selfId, roomKey, card) => node.agent.nearbyRoomOwnerSign(selfId, roomKey, card),
      // the contact channel's door, as both shells hand it in
      door: (m) => node.contactThreadChannel.cardAtDoor(m),
      // Accept on the room screen: the message request's own accept, as both shells hand it in
      acceptRequest: (from, persona) => acceptMessageRequest({ callSkill: (app, op, args) => node.agent.callSkill(app, op, args), channel: node.contactThreadChannel, from, ...(persona ? { persona } : {}) }),
    });
    return createNearbyRoomBinding({
      sendPeerMessage: async (to, payload) => { const p = JSON.parse(JSON.stringify(payload)); wire.push({ from: roomKey, to, payload: p }); rooms[to]?.onPeerMessage(roomKey, p); return { delivered: true }; },
      listPeers: () => [{ pubKey: otherKey }], myAddress: () => roomKey,
      myReachCard: (key) => identity.myReachCard(key), takeCard: (card, m) => identity.takeReachCard(card, m),
      acceptCard: (contactId) => identity.acceptReachCard(contactId),
      onError: (err, phase) => refused.push(`${phase}: ${err?.message ?? err}`), onShare: () => {},
    });
  };

  beforeAll(async () => {
    relay = await startJourneyRelay();
    [tess, fair] = await Promise.all([boot('tess'), boot('fair')]);
    await connectNodesOverRelay([tess, fair], { relayUrl: relay.url });
    rooms['room-tess'] = roomOf(tess, 'room-tess', 'room-fair');
    rooms['room-fair'] = roomOf(fair, 'room-fair', 'room-tess');
  }, 120_000);
  afterAll(async () => { await teardown(tess, fair); await relay?.close?.(); });

  it('a card nobody asked for waits at the contact door as a message request: nothing in the book, no thread', async () => {
    // Frits 2026-12-04: Tess never shared hers with Fair, so Fair's card does not write itself into her book
    const seen = []; rooms['room-tess'].subscribeToReach((r) => seen.push(r));
    const before = (await contactsOf(tess)).length;
    expect(await rooms['room-fair'].shareReach('room-tess', { wantBack: true, press: PRESS })).toMatchObject({ ok: true });
    await rooms['room-tess'].settled();
    expect(seen, 'no thread opens').toEqual([]);
    expect((await contactsOf(tess)).length, 'nothing enters the book').toBe(before);
    expect(refused.some((l) => /not kept: held/.test(l)), 'the room says the door held it').toBe(true);
    const fairCardKey = decodeContactCard(wire.find((w) => w.from === 'room-fair' && w.payload.subtype === 'nearby-reach').payload.reach.card).pubKey;
    const req = (await requestsOf(tess)).find((q) => q.from === fairCardKey);
    expect(req?.card, 'held on Fair\'s message request, with her card').toBeTruthy();
    refused.length = 0;
  }, 60_000);

  it('Tess taps Accept on the room screen: the request\'s own accept puts the card in the book, the thread opens with the share-back prompt, and the first line reaches Fair', async () => {
    const fairCardKey = decodeContactCard(wire.find((w) => w.from === 'room-fair' && w.payload.subtype === 'nearby-reach').payload.reach.card).pubKey;
    // the card waits ON THE ROOM SCREEN (Frits 2026-12-04) until a tap
    expect(rooms['room-tess'].cardsAtDoor(), 'the room screen lists the held card').toEqual([expect.objectContaining({ from: 'room-fair', contactId: fairCardKey, wantBack: true })]);
    const opened = []; rooms['room-tess'].subscribeToReach((r) => opened.push(r));
    expect(await rooms['room-tess'].acceptCardAtDoor('room-fair', { press: PRESS_ACCEPT }), 'Accept, from a press').toMatchObject({ ok: true });
    expect((await requestsOf(tess)).some((q) => q.from === fairCardKey), 'the request is gone: accepted, not accepted twice').toBe(false);
    expect(opened.map((r) => r.contactId), 'the thread opens as for any card taken').toEqual([fairCardKey]);
    expect(rooms['room-tess'].pendingReachFrom(fairCardKey), 'she asked for mine back: the share-back prompt').toBeTruthy();
    expect(rooms['room-tess'].cardsAtDoor(), 'nothing left on the room screen').toEqual([]);
    const toFairCard = decodeContactCard(wire.find((w) => w.from === 'room-fair' && w.payload.subtype === 'nearby-reach').payload.reach.card);
    const seen = [{ card: wire.find((w) => w.from === 'room-fair' && w.payload.subtype === 'nearby-reach').payload.reach.card, contactId: toFairCard.pubKey, address: toFairCard.peerAddr }];
    expect(refused, 'nothing was refused on the way').toEqual([]);
    // the card is the room self's own: it names the key that owns the room key at Fair's agent
    const card = decodeContactCard(seen[0].card);
    expect(card.pubKey, 'the card of the self that entered the room').toBe(fair.agent.nearbyRoomOwnerOf('default'));
    // ...and it is in the BOOK, where the send gate looks
    expect((await contactsOf(tess)).some((c) => (c.webid ?? c.pubKey) === seen[0].contactId), 'the card is a book row').toBe(true);
    expect(await tess.agent.isKeptContact?.(seen[0].address), 'the send gate knows the address').toBe(true);

    const t = tess.contactThreadChannel.sendTurn({ peerAddr: seen[0].address, text: 'Hoi Fair, eerste regel', messageId: 'tess-first-1' });
    const sent = await t.sent.catch((e) => ({ error: String(e?.message ?? e) }));
    expect(JSON.stringify(sent), 'the first line to a contact made by a Nearby card is held as an unknown address').not.toMatch(/unknown-address/);
    expect(await until(async () => ((await requestsOf(fair)).some((q) => q.from === tess.pubKey) ? true : null), { timeout: 20_000, step: 300 }),
      'Fair never got the first line').toBe(true);
  }, 60_000);

  it('share back: Fair takes Tess\'s card the same way and can write to her', async () => {
    const seen = []; rooms['room-fair'].subscribeToReach((r) => seen.push(r));
    // from the contact's thread, keyed by the address the card named: it goes to the room key that card came from
    const fairAddr = fair.agent.nearbyRoomOwnerOf('default');
    // Tess shares back from the room (her press): Fair shared hers with Tess first, so Tess's card lands by itself
    expect(await rooms['room-tess'].shareReach('room-fair', { wantBack: false, press: { trigger: 'reach-back-yes', event: {} } })).toMatchObject({ ok: true });
    await rooms['room-fair'].settled();
    expect(seen).toHaveLength(1);
    expect(seen[0].wantBack).toBe(false);
    expect(await fair.agent.isKeptContact?.(seen[0].address)).toBe(true);
    expect(fairAddr).toBeTruthy();
    const t = fair.contactThreadChannel.sendTurn({ peerAddr: seen[0].address, text: 'Hoi Tess, terug', messageId: 'fair-back-1' });
    const sent = await t.sent.catch((e) => ({ error: String(e?.message ?? e) }));
    expect(JSON.stringify(sent)).not.toMatch(/unknown-address/);
  }, 60_000);

  it('a card handed out from another room key is refused, and names its refusal', async () => {
    // someone in the room re-sends Fair's card and her signature as their own: the signature binds the card to 'room-fair'
    const fairs = wire.find((w) => w.from === 'room-fair' && w.payload.subtype === 'nearby-reach').payload;
    expect(readReach(fairs, 'room-fair').ok, 'the control: from its own room key it reads').toBe(true);
    expect(readReach(fairs, 'room-mallory')).toEqual({ ok: false, reason: 'card-not-its-senders' });
    // ...and another person's card under one's own signature does not pass either (the card's key is the one that must sign)
    const mallorySig = tess.agent.nearbyRoomOwnerSign('default', 'room-tess', fairs.reach.card);
    expect(mallorySig, 'Tess can sign that she sends this card from her room key; it is still not HER card').toBeTruthy();
    expect(readReach({ ...fairs, reach: { ...fairs.reach, sig: mallorySig } }, 'room-tess')).toEqual({ ok: false, reason: 'card-not-its-senders' });
    const before = (await contactsOf(tess)).length;
    const seen = []; rooms['room-tess'].subscribeToReach((r) => seen.push(r));
    rooms['room-tess'].onPeerMessage('room-mallory', fairs);
    await rooms['room-tess'].settled();
    expect(seen, 'no thread opens').toEqual([]);
    expect((await contactsOf(tess)).length, 'and nothing enters the book').toBe(before);
    expect(refused.some((l) => /card-not-its-senders/.test(l))).toBe(true);
  });

  it('in the room as a persona, the card is the PERSONA\'s: its key signs, and nothing of the general persona rides along', async () => {
    const personaId = (await fair.agent.callSkill('agents', 'createProfile', { name: 'Buurt' })).id;
    const B = fair.agent.persona(personaId);
    await fair.agent.sa.relays.add(relay.url, { identity: B.chatId, awaitReady: true });   // a persona speaks on its own socket
    rooms['room-fair-b'] = roomOf(fair, 'room-fair-b', 'room-tess', { id: personaId, name: 'Buurt' });
    const seen = []; rooms['room-tess'].subscribeToReach((r) => seen.push(r));
    // Tess shared her card with this room key first (her press): the persona's card comes back chosen
    expect(await rooms['room-tess'].shareReach('room-fair-b', { wantBack: true, press: PRESS })).toMatchObject({ ok: true });
    expect(await rooms['room-fair-b'].shareReach('room-tess', { wantBack: false, press: PRESS })).toMatchObject({ ok: true });
    await rooms['room-tess'].settled();
    expect(seen).toHaveLength(1);
    const card = decodeContactCard(seen[0].card);
    expect(card.pubKey, 'the persona\'s own key').toBe(B.chatId.pubKey);
    expect(seen[0].address).toBe(B.chatId.pubKey);
    const sentCard = JSON.stringify(wire.filter((w) => w.from === 'room-fair-b'));
    expect(sentCard.includes(fair.agent.nearbyRoomOwnerOf('default')), 'the general persona\'s chat key is not in what left').toBe(false);
    expect(JSON.stringify(card).includes(fair.pubKey), 'nor its address in the card').toBe(false);
    expect(await tess.agent.isKeptContact?.(B.chatId.pubKey)).toBe(true);
    // a self this device does not run signs nothing: nothing is shared as it
    expect(fair.agent.nearbyRoomOwnerSign('p-not-here', 'room-fair-b', seen[0].card)).toBeNull();
  }, 60_000);

  it('the chat key signs a card for a room key and nothing else: no call makes it sign a string of the caller\'s choosing', async () => {
    const card = (await fair.agent.callSkill('pinboard', 'getContactShareQr', {})).payload;
    const key = fair.agent.nearbyRoomOwnerOf('default');
    const sig = fair.agent.nearbyRoomOwnerSign('default', 'room-x', card);
    // what it signed is the reach message, under the reach's own domain
    expect(AgentIdentity.verify(reachCardMessage('room-x', card), sig, key)).toBe(true);
    // ...never the caller's words: not as the card, not as the room key, not smuggled in behind a line break
    const chosen = 'I hereby admit this address to every circle';
    for (const [roomKey, c] of [['room-x', chosen], [chosen, chosen], [`room-x\n${chosen}`, card], ['room-x', `${card}\n${chosen}`], ['', card], [null, card], ['room-x', null]]) {
      expect(fair.agent.nearbyRoomOwnerSign('default', roomKey, c), JSON.stringify([roomKey, String(c).slice(0, 30)])).toBeNull();
    }
    expect(AgentIdentity.verify(chosen, sig, key), 'and the signature it gave is not one over the chosen words').toBe(false);
  });
});
