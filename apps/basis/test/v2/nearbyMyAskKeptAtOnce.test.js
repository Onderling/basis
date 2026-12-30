/**
 * MY QUESTION IS MINE THE MOMENT IT GOES OUT, NOT WHEN THE SLOWEST DEVICE GIVES UP (two phones and a silent third,
 * 2026-12-07): the asker's own "Your question" line showed only after 85 s and 66 s, when the fan to a device that never
 * answered timed out; an answer that came in meanwhile found no ask of mine and was lost; and the notice still said
 * "not arrived yet" of the person who had answered. The binding recorded the ask after the whole broadcast returned.
 *
 * One wire, three peers: b answers at once, c never answers until the test lets go of it.
 */
import { describe, it, expect } from 'vitest';
import { createNearbyRoomBinding } from '../../src/v2/nearbyRoomBinding.js';
import { createAsk, answerAsk } from '../../src/v2/nearbyAsks.js';

const T0 = 1_700_000_000_000;
const now = () => T0;
const tick = () => new Promise((r) => { setTimeout(r, 0); });

function room({ bHeld = false } = {}) {
  const nodes = {};
  let releaseC = null;
  const cHangs = new Promise((resolve) => { releaseC = resolve; });
  const make = (addr, others) => createNearbyRoomBinding({
    sendPeerMessage: async (to, payload) => {
      if (to === 'c') { await cHangs; throw new Error('no handshake with c'); }
      nodes[to]?.onPeerMessage(addr, JSON.parse(JSON.stringify(payload)));
      // the relay held it for b (no live socket at that moment), and b had it a moment later
      return to === 'b' && bHeld ? { held: true } : { delivered: true };
    },
    listPeers: () => others.map((pubKey) => ({ pubKey })),
    myAddress: () => addr,
    now,
  });
  nodes.a = make('a', ['b', 'c']);
  nodes.b = make('b', ['a']);
  return { ...nodes, releaseC: () => releaseC() };
}

describe('my question is on my screen at once, and an early answer is kept', () => {
  it('while a silent device holds the fan, the ask is mine and b\'s answer sits under it', async () => {
    const { a, b, releaseC } = room();
    const seenByB = []; b.subscribeToAsks((ask) => seenByB.push(ask));
    let reread = 0; a.subscribeToHeard(() => { reread += 1; });

    const built = createAsk({ text: 'wie heeft een ladder?', from: 'a', now });
    const going = a.askChannel.broadcast(built.ask);
    await tick();

    expect(a.myAsks().map((e) => e.ask.id), 'my own question waits for the slowest device').toEqual([built.ask.id]);
    expect(reread, 'the screen was not told to re-read my questions').toBeGreaterThan(0);
    expect(seenByB).toHaveLength(1);

    const answer = answerAsk({ ask: seenByB[0], text: 'ik, kom maar langs', from: 'b', now }).answer;
    await b.askChannel.sendAnswer(answer, 'a');
    expect(a.myAsks()[0].answers.map((x) => x.text), 'the early answer was lost').toEqual(['ik, kom maar langs']);

    releaseC();
    const r = await going;
    expect(r.left.map((l) => l.address)).toEqual(['c']);
    expect(a.myAsks()[0].answers).toHaveLength(1);
  });

  it('the notice does not call someone "not arrived yet" who has answered', async () => {
    const { a, b, releaseC } = room({ bHeld: true });
    const seenByB = []; b.subscribeToAsks((ask) => seenByB.push(ask));
    const built = createAsk({ text: 'wie heeft een ladder?', from: 'a', now });
    const going = a.askChannel.broadcast(built.ask);
    await tick();
    await b.askChannel.sendAnswer(answerAsk({ ask: seenByB[0], text: 'ik', from: 'b', now }).answer, 'a');
    releaseC();
    const r = await going;
    expect(r.left, JSON.stringify(r.left)).toEqual([{ address: 'c', why: 'failed' }]);
  });

  it('a broadcast that throws leaves no question of mine behind', async () => {
    const a = createNearbyRoomBinding({
      sendPeerMessage: async () => ({ delivered: true }),
      listPeers: () => { throw new Error('the peer list is gone'); },
      myAddress: () => 'a',
      now,
    });
    const built = createAsk({ text: 'x', from: 'a', now });
    await expect(a.askChannel.broadcast(built.ask)).rejects.toThrow();
    expect(a.myAsks()).toEqual([]);
    // …and nothing counts as heard for it: no count shown, and a delivery receipt for it is not taken as an ask's
    expect(a.heardBy(built.ask.id)).toBe(0);
    expect(a.onReceipt('b', { subtype: 'delivery-receipt', messageId: built.ask.id }), 'a receipt for a withdrawn ask was counted').toBe(false);
  });
});
