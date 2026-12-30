/**
 * QUIET MEANS THEY DO NOT SEE YOU, ALSO WHOEVER ARRIVES AFTER (two phones and a listener on the Wi-Fi, 2026-12-23). The
 * Samsung set "Quiet for now": its announcement went off the wire within 2 s, as promised. The Fairphone then entered
 * the room and listed it by name ("Noa") for minutes. A quiet device still LISTENS (that is what quiet is), so it found
 * the newcomer, and the room binding greeted every newly found peer with its face, never asking whether this device is
 * seen. After a hidden leave the binding now greets nobody new; when this device is seen again it greets those it met
 * meanwhile.
 */
import { describe, it, expect } from 'vitest';
import { createNearbyRoomBinding, PRESENCE_MESSAGE } from '../../src/v2/nearbyRoomBinding.js';

const T0 = 1_700_000_000_000;
const tick = () => new Promise((r) => setTimeout(r, 0));

function quietRoom() {
  const sent = [];
  let peers = [{ pubKey: 'early' }];
  let push = null;
  const b = createNearbyRoomBinding({
    sendPeerMessage: async (to, payload) => { sent.push({ to, payload }); },
    listPeers: () => peers,
    subscribeToPeers: (fn) => { push = fn; fn(peers); return () => { push = null; }; },
    myAddress: () => 'me',
    myFace: async () => ({ label: 'Noa' }),
    now: () => T0, onShare: () => {},
  });
  const arrive = (id) => { peers = [...peers, { pubKey: id }]; push?.(peers); };
  const namesTo = (id) => sent.filter((s) => s.to === id && s.payload?.subtype === PRESENCE_MESSAGE && s.payload.presence?.label);
  return { b, sent, arrive, namesTo };
}

describe('a quiet device names itself to nobody', () => {
  it('a peer found after a hidden leave is not greeted with my name', async () => {
    const { b, arrive, namesTo } = quietRoom();
    await tick();
    expect(namesTo('early')).toHaveLength(1);              // visible: the peer already here heard my name
    await b.announceLeaving({ hidden: true });             // Quiet for now (or Nobody, or the radio off)
    arrive('late');
    await tick(); await tick();
    expect(namesTo('late')).toEqual([]);                   // the newcomer hears nothing of me
  });

  it('seen again: the peer met while quiet is greeted then', async () => {
    const { b, arrive, namesTo } = quietRoom();
    await tick();
    await b.announceLeaving({ hidden: true });
    arrive('late');
    await tick();
    await b.screenDeps().announceArriving();
    await tick(); await tick();
    expect(namesTo('late').length).toBeGreaterThan(0);
  });

  it('a plain leave (the view closed) does not stop greeting the next visit', async () => {
    const { b, arrive, namesTo } = quietRoom();
    await tick();
    await b.announceLeaving();
    arrive('later');
    await tick(); await tick();
    expect(namesTo('later')).toHaveLength(1);
  });
});
