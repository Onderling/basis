// @reads-source: this test reads source as text, so rung 1 runs it (docs/conventions/verification-ladder.md).
/**
 * WHO IS HERE SHOWS ON BOTH TABS, AND A TAP ON A PERSON DOES SOMETHING VISIBLE AT ONCE. A walk on two phones found the
 * people nearby listed only under Questions, and a tap on a person giving nothing (the chat that opened later was a
 * card's thread). Ruled: the people are declared on Conversation too; a tap on a CONTACT opens their thread (the door
 * the Contacts list uses), a tap on anyone else (no card from them this visit) says one line: how to reach them (still by a
 * card only). Whether a row is a contact is decided in the shared Nearby model (`row.tap`), from the cards the room
 * binding holds (`contactOf`: the room key a card came from → the contact it made).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createNearbyScreen } from '../../src/v2/nearbyScreen.js';
import { createNearbyRoomBinding, reachCardMessage } from '../../src/v2/nearbyRoomBinding.js';
import { encodeContactCard } from '@onderling-app/pinboard/lib/contactCard';
import { sectionsOf } from '../../src/v2/screenSections.js';
import en from '../../src/locales/circle.en.json' with { type: 'json' };
import nl from '../../src/locales/circle.nl.json' with { type: 'json' };

const read = (p) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');
const T0 = 1_700_000_000_000;
// a card signed for the room key it is shared in (the room self's signer), and a check that reads it back
const fakeSig = (key, message) => { let h = 5381; for (const ch of `${key}|${message}`) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0; return `sig-${h.toString(36)}`; };
const verify = (message, sig, key) => sig === fakeSig(key, message);
const cardOf = (key) => `onderling-contact://${encodeContactCard({ webid: key, pubKey: key, displayName: 'Naam', peerAddr: key, relays: ['wss://relay.test'] })}`;
const signer = (key) => (roomKey) => ({ card: cardOf(key), sig: fakeSig(key, reachCardMessage(roomKey, cardOf(key))) });
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('who is here, on both tabs', () => {
  it('the people are declared on Conversation (after the chat) as well as on Questions', () => {
    const conv = sectionsOf('nearbyConversation').map((s) => s.id);
    expect(conv).toContain('nearby-peers');
    expect(conv.indexOf('nearby-peers')).toBeGreaterThan(conv.indexOf('nearby-chat'));
    expect(sectionsOf('nearbyQuestions').map((s) => s.id)).toContain('nearby-peers');
  });
});

describe('a tap on a person', () => {
  const screenWith = (contactOf) => {
    let push = null;
    const screen = createNearbyScreen({
      subscribeToPeers: (fn) => { push = fn; return () => {}; },
      contactOf, myRoomAddress: () => 'me', now: () => T0, t: (k) => k,
    });
    screen.open();
    return { screen, push: (p) => push(p) };
  };

  it('a contact\'s row opens their thread, by the contact the card made (never the room key)', async () => {
    const { screen, push } = screenWith((roomKey) => (roomKey === 'roomKeyAnsAA' ? 'A-self' : null));
    push([{ pubKey: 'roomKeyAnsAA', displayName: 'Ans', skills: [] }, { pubKey: 'roomKeyKeesK', displayName: 'Kees', skills: [] }]);
    await tick();
    const rows = screen.model().rows;
    expect(rows.find((r) => r.id === 'roomKeyAnsAA').tap).toEqual({ kind: 'contact', contactId: 'A-self', name: 'Ans' });
    // no card from them this visit: one line on how to reach them, no claim about who they are
    expect(rows.find((r) => r.id === 'roomKeyKeesK').tap).toEqual({ kind: 'no-card', notice: { key: 'how_to_reach', vars: { name: 'Kees' } } });
    for (const bundle of [en, nl]) expect(bundle.nearbyScreen.how_to_reach.text).toContain('{{name}}');
    expect(en.nearbyScreen.not_contact_yet, 'the old words claimed what the room cannot know').toBeUndefined();
  });

  it('the room binding answers which contact a room key is: the card that came from it', async () => {
    const nodes = {};
    const make = (addr, other, mine) => createNearbyRoomBinding({
      sendPeerMessage: async (to, payload) => { nodes[to]?.onPeerMessage(addr, JSON.parse(JSON.stringify(payload))); return { delivered: true }; },
      listPeers: () => [{ pubKey: other }], myAddress: () => addr, now: () => T0, myAddresses: () => mine,
      // a card is taken through the contact door into the book (nearbyIdentity.js); here a door that knows it
      takeCard: async () => ({ ok: true }),
      myReachCard: signer(mine.address), verify,
    });
    nodes.a = make('a', 'b', { address: 'A-self', relay: { url: 'wss://relay.test' } });
    nodes.b = make('b', 'a', { address: 'B-self', relay: { url: 'wss://relay.test' } });
    expect(nodes.b.screenDeps().contactOf('a')).toBeNull();
    await nodes.a.shareReach('b', { press: { trigger: 'chip', event: {} } });
    await nodes.b.settled();   // the card lands once the door has answered
    expect(nodes.b.screenDeps().contactOf('a')).toBe('A-self');
    expect(nodes.a.screenDeps().contactOf('b'), 'my own card shared makes nobody MY contact').toBeNull();
  });

  it('both shells paint the model\'s tap: the contact through their Contacts door, anyone else as a notice', () => {
    const web = read('../../web/v2/circleNearby.js');
    const mobile = read('../../../basis-mobile/src/screens/v2/CircleLauncherScreen.js');
    expect(/row\.tap/.test(web)).toBe(true);
    expect(/row\.tap/.test(mobile)).toBe(true);
    expect(/openContactThreadById\(\s*tap\.contactId/.test(mobile)).toBe(true);
  });
});
