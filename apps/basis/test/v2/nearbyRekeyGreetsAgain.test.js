/**
 * A NEW ROOM KEY GREETS THE ROOM AGAIN, across two real agents.
 *
 * Two phones (2026-12-23): the Samsung set Nearby to Visible as "Noa" while the Fairphone was already in the room. The
 * Fairphone never named her ("2 more here who aren't showing a name", 25 s and 65 s later); a restart of only the
 * Fairphone's app named her at once. Quiet and back to Visible did the same.
 *
 * A key change is a new presence (nearbyRoomKey.js): the other phone meets this one under the NEW room key and holds no
 * name for it until it is greeted from that key. The binding greeted a peer once, by the peer's id, and the peer's id
 * does not change when MY key does: when the drop and the redial fell inside one peer-list update, the peer stayed
 * "known" and was never greeted again. The restart worked because the other phone then was new to this one.
 *
 * Composed as nearbyFaceRetractionCrossPeer.test.js composes the room: each side enters through the real
 * createNearbyRoomKey over its agent, the room binding speaks as that key, the shared bus stands in for the LAN.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { createNearbyRoomBinding } from '../../src/v2/nearbyRoomBinding.js';
import { createNearbyRoomKey } from '../../src/v2/nearbyRoomKey.js';
import { bootRealAgentNode, connectAgentsOverBus, until, teardown } from '../support/pairRealAgents.js';

describe('a room key that changes while the other phone stays in the room', () => {
  let A; let B;
  afterAll(async () => { await teardown(A, B); });

  it('the other phone is greeted again from the new key, and names this one', async () => {
    A = await bootRealAgentNode('noa');
    B = await bootRealAgentNode('fair');
    await connectAgentsOverBus(A, B);
    const keyOf = (node) => createNearbyRoomKey({
      roomSelf: () => null,
      identityFor: (selfId, ns) => node.agent.nearbyRoomIdentityFor(selfId, ns),
      ownerOf: (selfId) => node.agent.nearbyRoomOwnerOf(selfId),
      registerSelfIdentity: (address, identity, o) => node.agent.sa.registerSelfIdentity(address, identity, o) === true,
      forgetSelfIdentity: (address) => node.agent.sa.forgetSelfIdentity?.(address),
      setLanIdentity: async (identity) => { if (identity?.pubKey) await node._busTransport.addAddress(identity.pubKey); return identity?.pubKey ?? null; },
    });
    const keyA = keyOf(A); const keyB = keyOf(B);
    await keyA.viewOpened(); await keyB.viewOpened();
    const firstA = keyA.address();

    // what each radio lists, and the screens' subscriptions to it (the peer source calls these on every change)
    const peersOfA = [{ pubKey: keyB.address() }]; let peersOfB = [{ pubKey: firstA }];
    let onA = null; let onB = null;
    let face = { label: 'Noa' };
    const roomA = createNearbyRoomBinding({
      sendPeerMessage: (addr, payload, opts) => A.agent.sendPeerMessage(addr, payload, opts),
      listPeers: () => peersOfA, subscribeToPeers: (fn) => { onA = fn; return () => {}; },
      myAddress: () => keyA.address(), myFace: () => face,
    });
    const roomB = createNearbyRoomBinding({
      sendPeerMessage: (addr, payload, opts) => B.agent.sendPeerMessage(addr, payload, opts),
      listPeers: () => peersOfB, subscribeToPeers: (fn) => { onB = fn; return () => {}; },
      myAddress: () => keyB.address(), myFace: () => ({ label: 'Fair' }),
    });
    let drained = 0;
    const pump = () => { while (drained < B.received.length) { const e = B.received[drained++]; roomB.onPeerMessage(e.from, e.payload); } };

    onA(peersOfA); onB(peersOfB);
    await until(() => { pump(); return roomB.presenceOf(firstA)?.label === 'Noa'; });

    // Noa's key changes (Visible again, a new entry): the radio drops the old connection and redials under the new key
    await keyA.viewClosed(); await keyA.leave(); await keyA.viewOpened();
    const secondA = keyA.address();
    expect(secondA, 'a new entry is a new room key').not.toBe(firstA);
    face = { label: 'Noa' };
    // Fair's radio meets Noa under the new key; Noa's radio still lists Fair, with no gap seen in between
    peersOfB = [{ pubKey: secondA }]; onB(peersOfB);
    onA(peersOfA);
    await until(() => { pump(); return roomB.presenceOf(secondA)?.label === 'Noa'; }, { timeoutMs: 5000 }).catch(() => {});
    expect(roomB.presenceOf(secondA)?.label, 'Fair names Noa under her new room key').toBe('Noa');
  }, 60_000);
});
